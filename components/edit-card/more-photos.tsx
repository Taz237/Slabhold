"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Camera, ImagePlus, X } from "lucide-react";
import { focusRing } from "@/components/add-card/flow-ui";
import { PhotoFileInputs } from "@/components/photo-file-inputs";
import { useSocial } from "@/components/social-provider";
import {
  CARD_PHOTO_LABELS,
  CARD_PHOTO_LIMIT_ERROR,
  addCardPhoto,
  announceCardPhotosChanged,
  cardPhotoLabelName,
  cardPhotosFull,
  loadCardPhotos,
  readCardExtraPhoto,
  removeCardPhoto,
  setCardPhotoLabel,
  type CardPhoto,
  type CardPhotoLabel,
} from "@/lib/cards/card-photos";
import { PHOTO_READ_ERROR } from "@/lib/photos";
import { loadSupabaseBrowser } from "@/lib/supabase/browser-lazy";

/**
 * Edit card: the extra photos (back, corners, close-ups), up to 4. A row of
 * tiles, an Add photo tile, and a label picker for the tapped tile. Drawn only
 * once the card_photos table is known to exist, so it stays hidden until the
 * SQL is applied.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TILE = "aspect-[4/5] w-full rounded-xl";
const LABEL_CHOICES: readonly (CardPhotoLabel | null)[] = [...CARD_PHOTO_LABELS, null];

export function MorePhotos({ cardId }: { cardId: string }) {
  const { mode, user } = useSocial();
  const userId = mode === "supabase" ? (user?.id ?? null) : null;
  const [loaded, setLoaded] = useState<{ available: boolean; photos: CardPhoto[] } | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!userId || !UUID.test(cardId)) return;
    let live = true;
    void loadSupabaseBrowser()
      .then((supabase) => (supabase ? loadCardPhotos(supabase, cardId) : null))
      .then((result) => {
        if (live && result) setLoaded(result);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [cardId, userId]);

  if (!userId || !loaded?.available) return null;
  const photos = loaded.photos;
  const setPhotos = (next: (current: CardPhoto[]) => CardPhoto[]) =>
    setLoaded((current) => (current ? { ...current, photos: next(current.photos) } : current));

  async function pick(file: File | undefined) {
    if (!file || adding) return;
    if (cardPhotosFull(photos.length)) {
      setError(CARD_PHOTO_LIMIT_ERROR);
      return;
    }
    setError(null);
    setAdding(true);
    try {
      const dataUrl = await readCardExtraPhoto(file);
      const supabase = await loadSupabaseBrowser();
      if (!supabase || !userId) throw new Error(PHOTO_READ_ERROR);
      const result = await addCardPhoto(supabase, { cardId, userId, dataUrl, current: photos });
      if (result.missing) {
        setLoaded({ available: false, photos: [] });
        return;
      }
      if (result.error || !result.photo) {
        setError(result.error ?? PHOTO_READ_ERROR);
        return;
      }
      const added = result.photo;
      setPhotos((current) => [...current, added]);
      setSelectedId(added.id);
      announceCardPhotosChanged(cardId);
    } catch (caught) {
      // readPhotoFile's own words: the HEIC, size and read messages.
      setError(caught instanceof Error && caught.message ? caught.message : PHOTO_READ_ERROR);
    } finally {
      setAdding(false);
    }
  }

  async function label(id: string, next: CardPhotoLabel | null) {
    const before = photos.find((photo) => photo.id === id)?.label ?? null;
    if (before === next) return;
    setError(null);
    setPhotos((current) => current.map((photo) => (photo.id === id ? { ...photo, label: next } : photo)));
    const supabase = await loadSupabaseBrowser().catch(() => null);
    const result = supabase ? await setCardPhotoLabel(supabase, id, next) : { error: PHOTO_READ_ERROR };
    if (result.error) {
      setPhotos((current) => current.map((photo) => (photo.id === id ? { ...photo, label: before } : photo)));
      setError(result.error);
      return;
    }
    announceCardPhotosChanged(cardId);
  }

  async function remove(photo: CardPhoto) {
    if (!userId || !confirm("Remove this photo?")) return;
    setError(null);
    const supabase = await loadSupabaseBrowser().catch(() => null);
    const result = supabase ? await removeCardPhoto(supabase, photo, userId) : { error: PHOTO_READ_ERROR };
    if (result.error) {
      setError(result.error);
      return;
    }
    setPhotos((current) => current.filter((item) => item.id !== photo.id));
    setSelectedId((current) => (current === photo.id ? null : current));
    announceCardPhotosChanged(cardId);
  }

  return (
    <MorePhotosView
      available
      photos={photos}
      adding={adding}
      error={error}
      selectedId={selectedId}
      onSelect={(id) => setSelectedId((current) => (current === id ? null : id))}
      onLabel={(id, next) => void label(id, next)}
      onRemove={(photo) => void remove(photo)}
      onLibrary={() => libraryRef.current?.click()}
      onCamera={() => cameraRef.current?.click()}
      inputs={<PhotoFileInputs cameraRef={cameraRef} libraryRef={libraryRef} onPick={(file) => void pick(file)} />}
    />
  );
}

export function MorePhotosView({
  available,
  photos,
  adding,
  error,
  selectedId,
  onSelect,
  onLabel,
  onRemove,
  onLibrary,
  onCamera,
  inputs,
}: {
  available: boolean;
  photos: readonly CardPhoto[];
  adding: boolean;
  error: string | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onLabel: (id: string, label: CardPhotoLabel | null) => void;
  onRemove: (photo: CardPhoto) => void;
  onLibrary: () => void;
  onCamera: () => void;
  inputs?: React.ReactNode;
}) {
  const titleId = useId();
  if (!available) return null;
  const full = cardPhotosFull(photos.length);
  const canAdd = !full && !adding;
  const selectedAt = photos.findIndex((photo) => photo.id === selectedId);
  const selected = selectedAt >= 0 ? photos[selectedAt] : null;

  return (
    <section aria-labelledby={titleId} data-more-photos="">
      <h2 id={titleId} className="mb-2 px-4 text-13 font-medium text-zinc-500">
        More photos
      </h2>
      <div className="rounded-2xl bg-white p-4 ring-1 ring-zinc-200/80 dark:bg-white/[0.035] dark:ring-white/[0.07]">
        {inputs}
        <ul className="grid grid-cols-4 gap-3">
          {photos.map((photo, index) => (
            <li key={photo.id} className="relative">
              <PhotoTile
                photo={photo}
                number={index + 1}
                selected={photo.id === selectedId}
                onSelect={() => onSelect(photo.id)}
              />
              <button
                type="button"
                onClick={() => onRemove(photo)}
                aria-label={photo.label ? `Remove ${cardPhotoLabelName(photo.label)} photo` : `Remove photo ${index + 1}`}
                className={`absolute -top-3 -right-3 grid size-11 place-items-center rounded-full ${focusRing}`}
              >
                <span className="grid size-6 place-items-center rounded-full bg-zinc-900 text-white ring-2 ring-white dark:bg-zinc-100 dark:text-zinc-950 dark:ring-zinc-900">
                  <X size={14} strokeWidth={2} aria-hidden="true" />
                </span>
              </button>
            </li>
          ))}
          {adding ? (
            <li>
              <div role="status" aria-label="Adding photo" data-photo-skeleton="" className={`skeleton-shimmer ${TILE} bg-zinc-200/60 dark:bg-white/[0.06]`} />
            </li>
          ) : null}
          {canAdd ? (
            <li>
              <button
                type="button"
                onClick={onLibrary}
                aria-label="Add photo from library"
                className={`${TILE} flex flex-col items-center justify-center gap-1 border border-dashed border-zinc-300 text-zinc-600 transition-colors duration-150 ease-out hover:bg-zinc-50 motion-reduce:transition-none dark:border-white/15 dark:text-zinc-300 dark:hover:bg-white/[0.04] ${focusRing}`}
              >
                <ImagePlus size={18} strokeWidth={1.5} aria-hidden="true" />
                <span className="text-11 font-medium">Add photo</span>
              </button>
            </li>
          ) : null}
        </ul>

        {selected ? (
          <div role="radiogroup" aria-label={`Label for photo ${selectedAt + 1}`} className="mt-4 flex flex-wrap gap-2">
            {LABEL_CHOICES.map((choice) => {
              const on = selected.label === choice;
              return (
                <button
                  key={choice ?? "none"}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => onLabel(selected.id, choice)}
                  className={`inline-flex min-h-11 items-center rounded-full px-3 text-sm font-medium transition-colors duration-150 ease-out motion-reduce:transition-none ${focusRing} ${
                    on
                      ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
                      : "text-zinc-700 ring-1 ring-zinc-200 hover:bg-zinc-50 dark:text-zinc-200 dark:ring-white/10 dark:hover:bg-white/[0.04]"
                  }`}
                >
                  {cardPhotoLabelName(choice) ?? "No label"}
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="mt-3 flex min-h-11 items-center justify-between gap-3">
          <p className="text-13 text-zinc-500">
            {full ? CARD_PHOTO_LIMIT_ERROR : photos.length > 0 && !selected ? "Tap a photo to label it" : "Back, corners, close-ups. Up to 4"}
          </p>
          {canAdd ? (
            <button
              type="button"
              onClick={onCamera}
              className={`-mr-2 inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-3 text-sm font-medium text-violet-700 hover:bg-violet-600/5 dark:text-violet-300 ${focusRing}`}
            >
              <Camera size={16} strokeWidth={1.5} aria-hidden="true" />
              Take photo
            </button>
          ) : null}
        </div>

        {error && !(full && error === CARD_PHOTO_LIMIT_ERROR) ? (
          <p role="alert" className="mt-1 text-sm text-rose-600 dark:text-rose-400">{error}</p>
        ) : null}
      </div>
    </section>
  );
}

function PhotoTile({
  photo,
  number,
  selected,
  onSelect,
}: {
  photo: CardPhoto;
  number: number;
  selected: boolean;
  onSelect: () => void;
}) {
  // A file missing from storage shows a quiet tile, never a broken image.
  const [failed, setFailed] = useState(false);
  const name = cardPhotoLabelName(photo.label);
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={name ? `${name} photo, change label` : `Photo ${number}, add a label`}
      className={`relative block ${TILE} overflow-hidden bg-zinc-100 dark:bg-white/[0.06] ${focusRing} ${
        selected ? "ring-2 ring-violet-600" : "ring-1 ring-black/10 dark:ring-white/10"
      }`}
    >
      {failed ? (
        <span className="grid h-full w-full place-items-center px-1 text-center text-11 text-zinc-500">Photo {number}</span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={(img) => {
            if (img?.complete && img.naturalWidth === 0) setFailed(true);
          }}
          src={photo.url}
          alt={name ?? `Photo ${number}`}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-contain"
        />
      )}
      {name ? (
        <span className="absolute inset-x-0 bottom-0 bg-black/60 px-1 py-1 text-center text-11 font-medium text-white">{name}</span>
      ) : null}
    </button>
  );
}
