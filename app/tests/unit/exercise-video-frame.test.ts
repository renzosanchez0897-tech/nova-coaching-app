import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ExerciseVideo } from '@/components/today/exercise-video';

const FILE = 'https://example.com/exercise-videos/frog-machine.mp4';
const PICTURE = 'https://example.com/exercise-videos/frog-machine.jpg';

const render = (props: Partial<Parameters<typeof ExerciseVideo>[0]>) =>
  renderToStaticMarkup(createElement(ExerciseVideo, { src: FILE, thumbnail: null, name: 'Frog Machine', ...props }));

describe('the video frame in the exercise gallery', () => {
  it('is a button named for its exercise', () => {
    const html = render({ look: 'frame', thumbnail: PICTURE });
    expect(html).toContain('<button type="button" aria-label="Watch how to do Frog Machine"');
    expect(html).toContain(`src="${PICTURE}"`);
  });

  it('shows the first moment of the clip when no picture is saved', () => {
    expect(render({ look: 'frame' })).toContain(`src="${FILE}#t=0.1"`);
  });

  it('does not load a clip as well when a picture is saved', () => {
    expect(render({ look: 'frame', thumbnail: PICTURE })).not.toContain('<video');
  });

  it('opens any other secure link in a new tab', () => {
    const html = render({ look: 'frame', src: 'https://www.youtube.com/shorts/abc' });
    expect(html).toContain('href="https://www.youtube.com/shorts/abc"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('aria-label="Watch how to do Frog Machine (opens in a new tab)"');
    expect(html).not.toContain('<video');
  });

  it('shows nothing for a link that is not secure', () => {
    expect(render({ look: 'frame', src: 'http://example.com/clip.mp4' })).toBe('');
  });
});

describe('the video row in a workout', () => {
  it('keeps its words beside the frame', () => {
    const html = render({ thumbnail: PICTURE });
    expect(html).toContain('Watch how to do Frog Machine</span>');
    expect(html).not.toContain('aria-label="Watch how to do Frog Machine"');
  });

  it('does not start a clip before the pop-up is opened', () => {
    expect(render({ thumbnail: PICTURE })).not.toContain('autoPlay');
    expect(render({ thumbnail: PICTURE })).not.toContain('<video');
  });
});
