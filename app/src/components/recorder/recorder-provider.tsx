'use client';

import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  MESSAGE_VIDEO_MAX_SECONDS,
  RECORDING_AUDIO_BITS,
  RECORDING_STOP_BYTES,
  RECORDING_VIDEO_BITS,
  baseVideoType,
  clientIdFromPath,
  pickRecordingType,
  recordingSeconds,
  type CameraSize,
} from '@/lib/message-video';
import { RecorderOverlay } from './recorder-overlay';

// The coach's screen recorder. It lives in the coach layout, not in a page, so moving between coach pages keeps the
// recording, the camera and the microphone running. The Record page (Tools) starts it and sends the result; the camera
// bubble and the Stop button sit on top of every coach page. A reload, or leaving NOVA, ends it: the browser asks first.

export type RecorderStatus = 'idle' | 'starting' | 'recording' | 'ready';

export type Recording = {
  url: string;
  blob: Blob;
  type: string;
  seconds: number;
  size: number;
  // The client whose page the coach was on last, before or while recording, so the Record page can suggest them.
  clientId: string | null;
  recordedAt: Date;
};

export const RECORD_PAGE = '/coach/record';

// The texts are English keys; the Record page shows them in the coach's language.
const UNSUPPORTED = 'This browser cannot record the screen. Use Chrome, Edge or Firefox on a computer.';
const RECORDER_FAILED = 'The recording stopped because of an error. Try again.';
const NOTHING_RECORDED = 'Nothing was recorded. Try again.';
const STOPPED_AT_TIME = 'The recording stopped at 5 minutes, the longest a video can be.';
const STOPPED_AT_SIZE = 'The recording stopped at the size limit for one video.';

function cameraProblem(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'NOVA cannot use your camera and microphone. Allow them in the address bar, then press Start recording again.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera or microphone was found. Connect one, then try again.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'Another app is using your camera or microphone. Close it, then try again.';
  return RECORDER_FAILED;
}

function screenProblem(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'AbortError') return 'Screen sharing was not allowed, so nothing was recorded. Press Start recording to try again.';
  return RECORDER_FAILED;
}

type RecorderValue = {
  status: RecorderStatus;
  cameraSize: CameraSize;
  setCameraSize: (size: CameraSize) => void;
  // Seconds since the recording started.
  elapsed: number;
  error: string | null;
  notice: string | null;
  recording: Recording | null;
  cameraStream: MediaStream | null;
  start: () => Promise<void>;
  stop: () => void;
  // Throws the finished recording away (after it was sent, or when the coach does not want it).
  discard: () => void;
};

const RecorderContext = createContext<RecorderValue | null>(null);

export function useRecorder(): RecorderValue {
  const value = useContext(RecorderContext);
  if (!value) throw new Error('useRecorder is used outside the coach layout.');
  return value;
}

// For pieces of the shell that may also show outside the recorder (nothing to warn about there).
export function useRecorderStatus(): RecorderStatus {
  return useContext(RecorderContext)?.status ?? 'idle';
}

export function RecorderProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const pathRef = useRef(pathname);

  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [cameraSize, setCameraSize] = useState<CameraSize>('medium');
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);

  const display = useRef<MediaStream | null>(null);
  const camera = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const bytes = useRef(0);
  const startedAt = useRef(0);
  const stoppedAt = useRef(0);
  const stopReason = useRef<string | null>(null);
  const lastClient = useRef<string | null>(null);
  const busy = useRef(false);

  // The page the coach is on, and the last client page they opened since the last recording was sent or thrown away.
  useEffect(() => {
    pathRef.current = pathname;
    lastClient.current = clientIdFromPath(pathname) ?? lastClient.current;
  }, [pathname]);

  const releaseDevices = useCallback(() => {
    for (const stream of [display.current, camera.current]) stream?.getTracks().forEach((track) => track.stop());
    display.current = null;
    camera.current = null;
    setCameraStream(null);
  }, []);

  const stop = useCallback(() => {
    const active = recorder.current;
    if (!active || active.state === 'inactive') return;
    stoppedAt.current = performance.now();
    active.stop();
  }, []);

  const finish = useCallback(
    (type: string) => {
      const seconds = recordingSeconds(startedAt.current, stoppedAt.current || performance.now());
      releaseDevices();
      recorder.current = null;
      busy.current = false;
      const blob = new Blob(chunks.current, { type: baseVideoType(type) ?? type.split(';')[0] });
      chunks.current = [];
      if (blob.size === 0) {
        setError(NOTHING_RECORDED);
        setStatus('idle');
        return;
      }
      setRecording({ url: URL.createObjectURL(blob), blob, type: blob.type, seconds, size: blob.size, clientId: lastClient.current, recordedAt: new Date() });
      setNotice(stopReason.current === 'time' ? STOPPED_AT_TIME : stopReason.current === 'size' ? STOPPED_AT_SIZE : stopReason.current === 'error' ? RECORDER_FAILED : null);
      setStatus('ready');
      if (pathRef.current !== RECORD_PAGE) router.push(RECORD_PAGE);
    },
    [releaseDevices, router],
  );

  const discard = useCallback(() => {
    setRecording((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return null;
    });
    setNotice(null);
    setError(null);
    lastClient.current = clientIdFromPath(pathRef.current);
    setStatus((current) => (current === 'ready' ? 'idle' : current));
  }, []);

  const start = useCallback(async () => {
    if (busy.current) return;
    setError(null);
    setNotice(null);
    const devices = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
    const type = typeof MediaRecorder === 'undefined' ? null : pickRecordingType((candidate) => MediaRecorder.isTypeSupported(candidate));
    if (!devices?.getDisplayMedia || !devices.getUserMedia || !type) {
      setError(UNSUPPORTED);
      return;
    }
    busy.current = true;
    if (recording) discard();
    setStatus('starting');

    // The camera first, so its bubble is already on the page when the screen starts recording.
    try {
      camera.current = await devices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 640 }, facingMode: 'user' },
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      setCameraStream(camera.current);
    } catch (problem) {
      releaseDevices();
      busy.current = false;
      setError(cameraProblem(problem));
      setStatus('idle');
      return;
    }

    // The browser's own window asks for a tab, a window or the entire screen. This tab is offered too, which is the usual
    // pick: then the coach moves through NOVA while it records.
    try {
      display.current = await devices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 15 }, width: { max: 1920 }, height: { max: 1080 } },
        audio: false,
        selfBrowserSurface: 'include',
        surfaceSwitching: 'include',
        monitorTypeSurfaces: 'include',
      } as DisplayMediaStreamOptions);
    } catch (problem) {
      releaseDevices();
      busy.current = false;
      setError(screenProblem(problem));
      setStatus('idle');
      return;
    }

    const [screen] = display.current.getVideoTracks();
    // The browser's own "Stop sharing" button ends the screen track: that is a Stop.
    screen.addEventListener('ended', stop);
    const stream = new MediaStream([screen, ...camera.current.getAudioTracks()]);
    let active: MediaRecorder;
    try {
      active = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: RECORDING_VIDEO_BITS, audioBitsPerSecond: RECORDING_AUDIO_BITS });
    } catch {
      releaseDevices();
      busy.current = false;
      setError(RECORDER_FAILED);
      setStatus('idle');
      return;
    }
    chunks.current = [];
    bytes.current = 0;
    stopReason.current = null;
    stoppedAt.current = 0;
    active.ondataavailable = (event) => {
      if (event.data.size === 0) return;
      chunks.current.push(event.data);
      bytes.current += event.data.size;
      if (bytes.current >= RECORDING_STOP_BYTES && stopReason.current === null) {
        stopReason.current = 'size';
        stop();
      }
    };
    active.onerror = () => {
      stopReason.current = 'error';
      stop();
    };
    active.onstop = () => finish(active.mimeType || type);
    recorder.current = active;
    active.start(1000);
    startedAt.current = performance.now();
    setElapsed(0);
    setStatus('recording');
  }, [discard, finish, recording, releaseDevices, stop]);

  // The clock, and the stop at 5 minutes.
  useEffect(() => {
    if (status !== 'recording') return;
    const timer = window.setInterval(() => {
      const seconds = (performance.now() - startedAt.current) / 1000;
      setElapsed(seconds);
      if (seconds >= MESSAGE_VIDEO_MAX_SECONDS && stopReason.current === null) {
        stopReason.current = 'time';
        stop();
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [status, stop]);

  // A reload or leaving NOVA would lose the recording, or a recording not sent yet: the browser asks first.
  useEffect(() => {
    if (status === 'idle') return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [status]);

  // Leaving the coach pages (signing out) ends everything and frees the camera.
  useEffect(
    () => () => {
      const active = recorder.current;
      if (active && active.state !== 'inactive') {
        active.onstop = null;
        active.stop();
      }
      for (const stream of [display.current, camera.current]) stream?.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  const value: RecorderValue = { status, cameraSize, setCameraSize, elapsed, error, notice, recording, cameraStream, start, stop, discard };
  return (
    <RecorderContext.Provider value={value}>
      {children}
      <RecorderOverlay />
    </RecorderContext.Provider>
  );
}
