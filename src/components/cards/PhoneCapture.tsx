import { useCallback, useRef } from 'react';
import { Plus } from 'lucide-react';
import { useLocation, useMatch } from 'react-router-dom';
import type { Profile } from '@memex/core';
import { SPACE_PARAM, SPACES_PATH } from '../../constants/modules';
import { useFeedbackToast } from '../../hooks/useFeedbackToast';
import { useProfiles } from '../../hooks/useProfiles';
import FeedbackToast from '../ui/FeedbackToast';
import CaptureSheet, { type CaptureSheetHandle } from './CaptureSheet';

const NO_SPACES: Profile[] = [];
const nothing = () => {};

/**
 * The + beside a phone's tab bar (sheet s11's, as in the iPhone app): “Save
 * something” from any page, where a thumb is. In a space it files there.
 */
const PhoneCapture = () => {
  const { data: spaces } = useProfiles();
  const { search } = useLocation();
  const spacePage = useMatch(`${SPACES_PATH}/:spaceId`);
  const { toast, flash, handleAnimationEnd } = useFeedbackToast();
  const capture = useRef<CaptureSheetHandle>(null);
  // Not `autoFocus`: the phone only brings the keyboard up inside the press
  const open = useCallback(() => capture.current?.open(''), []);

  const wanted = spacePage?.params.spaceId ?? new URLSearchParams(search).get(SPACE_PARAM);
  const spaceId = spaces?.find((space) => space.id === wanted)?.id ?? null;

  return (
    <>
      <button type="button" className="mc-plus mc-phone-plus" aria-label="Save something" onClick={open}>
        <Plus aria-hidden="true" />
      </button>
      <CaptureSheet ref={capture} onClose={nothing} spaces={spaces ?? NO_SPACES} defaultSpaceId={spaceId} onFeedback={flash} />
      {toast !== null && <FeedbackToast message={toast.message} phase={toast.phase} action={toast.action} onAnimationEnd={handleAnimationEnd} />}
    </>
  );
};

export default PhoneCapture;
