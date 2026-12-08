export const PET_BASE_SIZE = Object.freeze({ width: 500, height: 360 });
export const PET_SCALE_LIMITS = Object.freeze({ min: 0.5, max: 1 });
export const PET_SCALE_PRESETS = Object.freeze([
  { label: '大（100%）', value: 1 },
  { label: '中（80%）', value: 0.8 },
  { label: '小（50%）', value: 0.5 },
]);

export function clampPetScale(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 1;
  return Math.min(PET_SCALE_LIMITS.max, Math.max(PET_SCALE_LIMITS.min, numeric));
}

export function petSizeForScale(value) {
  const scale = clampPetScale(value);
  return {
    width: Math.round(PET_BASE_SIZE.width * scale),
    height: Math.round(PET_BASE_SIZE.height * scale),
  };
}

export function petScaleForSize(width, height) {
  const widthScale = Number(width) / PET_BASE_SIZE.width;
  const heightScale = Number(height) / PET_BASE_SIZE.height;
  return clampPetScale(Math.min(widthScale, heightScale));
}

export function keepBottomRight(bounds, nextSize) {
  return {
    x: bounds.x + bounds.width - nextSize.width,
    y: bounds.y + bounds.height - nextSize.height,
    width: nextSize.width,
    height: nextSize.height,
  };
}

export function constrainPetPosition(position, windowSize, workArea, visiblePixels = 80) {
  const visible = Math.max(1, Math.min(visiblePixels, windowSize.width, windowSize.height));
  return {
    x: Math.round(Math.min(
      Math.max(position.x, workArea.x - windowSize.width + visible),
      workArea.x + workArea.width - visible,
    )),
    y: Math.round(Math.min(
      Math.max(position.y, workArea.y),
      workArea.y + workArea.height - visible,
    )),
  };
}

export function nextPetDragPosition(bounds, previousPointer, nextPointer, workArea) {
  return constrainPetPosition({
    x: bounds.x + nextPointer.x - previousPointer.x,
    y: bounds.y + nextPointer.y - previousPointer.y,
  }, bounds, workArea);
}
