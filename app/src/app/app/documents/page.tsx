import { redirect } from 'next/navigation';

// The Documents tab is now Labs, which also lists the documents the coach shared. Old links land there.
export default function DocumentsMovedPage() {
  redirect('/app/labs');
}
