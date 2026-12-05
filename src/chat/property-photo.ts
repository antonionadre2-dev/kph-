/** Persist canonical metadata only; translated labels and signed URLs are presentation. */
export const PROPERTY_PHOTO_LIMIT=12;
export const PROPERTY_PHOTO_LABELS=['kitchen','bathroom','windows','balcony','floors','other'] as const;
export type PropertyPhotoLabel=typeof PROPERTY_PHOTO_LABELS[number];
export const isPropertyPhotoLabel=(value:unknown):value is PropertyPhotoLabel=>PROPERTY_PHOTO_LABELS.includes(value as PropertyPhotoLabel);
