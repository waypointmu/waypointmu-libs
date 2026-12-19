import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { FrameApp } from '../src/frame/App';
import { resetStores } from '../../../editor-common/ui/src/state/stores';

beforeEach(() => resetStores());

describe('the screen is never blank', () => {
  it('with no view open it says when the Object Editor opens', () => {
    render(<FrameApp controller={{} as never} />);
    expect(screen.getByRole('status')).toHaveTextContent(/The Object Editor opens for MU\* games/);
  });
});
