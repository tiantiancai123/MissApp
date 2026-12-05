import { describe, expect, it } from 'vitest';
import { shouldCompleteBackGesture } from './backGesture';

describe('edge swipe back', () => {
  const swipe = { x: 136, translationX: 120, translationY: 5, velocityX: 100 };

  it('accepts a completed swipe even though its end is outside the edge', () => {
    expect(shouldCompleteBackGesture(swipe)).toBe(true);
  });

  it('accepts a short fast edge swipe', () => {
    expect(shouldCompleteBackGesture({ ...swipe, x: 76, translationX: 60, velocityX: 800 })).toBe(true);
  });

  it('rejects scrolling, middle-origin swipes, short drags and left swipes', () => {
    expect(shouldCompleteBackGesture({ ...swipe, translationY: 70 })).toBe(false);
    expect(shouldCompleteBackGesture({ ...swipe, x: 220 })).toBe(false);
    expect(shouldCompleteBackGesture({ ...swipe, x: 46, translationX: 30 })).toBe(false);
    expect(shouldCompleteBackGesture({ ...swipe, x: 0, translationX: -16 })).toBe(false);
    expect(shouldCompleteBackGesture({ ...swipe, x: NaN })).toBe(false);
  });
});
