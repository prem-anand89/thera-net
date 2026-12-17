import { useRef } from 'react';
import { PersonEditor, type PersonEditorHandle, type PersonEditorProps } from './TeamSection';

/**
 * Test harness: the person page opens the editor's windows through a handle; this gives a test the same two buttons.
 * Extra props the old card took (menu handlers, assignments, templates) are accepted and ignored.
 */
export function TeamMemberCard(props: PersonEditorProps & Record<string, unknown>) {
  const ref = useRef<PersonEditorHandle>(null);
  return (
    <>
      <button type="button" onClick={() => ref.current?.openEdit()}>Edit</button>
      <button type="button" onClick={() => ref.current?.openHours()}>Edit hours</button>
      <PersonEditor ref={ref} {...(props as PersonEditorProps)} />
    </>
  );
}
