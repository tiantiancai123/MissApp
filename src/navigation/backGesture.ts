/** 返回手势参数，单位为逻辑像素；速度为逻辑像素/秒。 */
export const BACK_GESTURE = {
  edgeWidth: 36,
  activationDistance: 20,
  verticalTolerance: 30,
  completionDistance: 95,
  flickDistance: 55,
  flickVelocity: 700,
};

type BackGesture = {
  x: number;
  translationX: number;
  translationY: number;
  velocityX: number;
};

export function shouldCompleteBackGesture(event: BackGesture): boolean {
  const { x, translationX, translationY, velocityX } = event;
  if (![x, translationX, translationY, velocityX].every(Number.isFinite)) return false;
  // x 是当前触点位置，必须减去位移才是起滑位置。
  const startX = x - translationX;
  return startX >= 0 && startX <= BACK_GESTURE.edgeWidth
    && Math.abs(translationY) <= BACK_GESTURE.verticalTolerance
    && (translationX >= BACK_GESTURE.completionDistance
      || (translationX >= BACK_GESTURE.flickDistance && velocityX >= BACK_GESTURE.flickVelocity));
}
