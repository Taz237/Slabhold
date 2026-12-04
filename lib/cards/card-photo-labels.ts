/**
 * The small, dependency-free part of extra card photos: label names and the
 * shape the card page draws. Kept apart from card-photos.ts so the card page
 * loads none of the upload code up front.
 */
export const CARD_PHOTO_LABELS = ["back", "corners", "other"] as const;
export type CardPhotoLabel = (typeof CARD_PHOTO_LABELS)[number];

const LABEL_NAMES: Record<CardPhotoLabel, string> = { back: "Back", corners: "Corners", other: "Other" };

/** What the card page needs to draw an extra. */
export type CardExtraPhoto = { url: string; label: CardPhotoLabel | null };

export function isCardPhotoLabel(value: unknown): value is CardPhotoLabel {
  return typeof value === "string" && (CARD_PHOTO_LABELS as readonly string[]).includes(value);
}

export function cardPhotoLabelName(label: CardPhotoLabel | null | undefined): string | null {
  return label ? LABEL_NAMES[label] : null;
}

/** Fired after an add, remove or relabel, so an open card page reloads its extras. */
export const CARD_PHOTOS_CHANGED = "slabhold:card-photos-changed";
