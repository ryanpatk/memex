import { useCallback, useRef } from 'react';
import { Plus } from 'lucide-react';
import type { Profile } from '@memex/core';
import { useFeedbackToast } from '../../hooks/useFeedbackToast';
import { useProfiles } from '../../hooks/useProfiles';
import FeedbackToast from '../ui/FeedbackToast';
import CaptureSheet, { type CaptureSheetHandle } from './CaptureSheet';

const NO_SPACES: Profile[] = [];
const nothing = () => {};

/**
 * The + beside a phone's tab bar (sheet s11's, as in the iPhone app): “Save
 * something” from any page, where a thumb is. (`@Space` in the text still files it.)
 */
const PhoneCapture = () => {
  const { data: spaces } = useProfiles();
  const { toast, flash, handleAnimationEnd } = useFeedbackToast();
  const capture = useRef<CaptureSheetHandle>(null);
  // Not `autoFocus`: the phone only brings the keyboard up inside the press
  const open = useCallback(() => capture.current?.open(''), []);

  return (
    <>
      <button type="button" className="mc-plus mc-phone-plus" aria-label="Save something" onClick={open}>
        <Plus aria-hidden="true" />
      </button>
      <CaptureSheet ref={capture} onClose={nothing} spaces={spaces ?? NO_SPACES} hideSpaces defaultSpaceId={null} onFeedback={flash} />
      {toast !== null && <FeedbackToast message={toast.message} phase={toast.phase} action={toast.action} onAnimationEnd={handleAnimationEnd} />}
    </>
  );
};

export default PhoneCapture;
