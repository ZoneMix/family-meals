import { useState, type ReactNode } from "react";
import { useApi, useTask } from "@/client/api";
import { formatTime } from "@/client/format";
import { send } from "@/client/queue";
import { say } from "@/client/store";
import { forgetUploads, sendPhotos } from "@/client/upload";
import type { PantryPhoto } from "@/lib/types";
import { Button, FileButton } from "@/primitives/controls";
import { Clock, Photo, Sending } from "./icons";
import { Problem, Tag } from "./pieces";

export const photoAddress = (id: string) => `/api/pantry/photos/${id}`;

/** Not every browser can draw a HEIC photo, and then an icon stands in for it. */
export function StoredPhoto({ id, alt }: { id: string; alt: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="photo">
      {broken ? (
        <span role="img" aria-label={alt}><Photo size={28} /></span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoAddress(id)} alt={alt} loading="lazy" decoding="async" onError={() => setBroken(true)} />
      )}
    </span>
  );
}

function WaitingPhoto({ photo }: { photo: PantryPhoto }) {
  const { busy, problem, run } = useTask();
  const taken = formatTime(photo.created_at);
  const remove = () => run(async () => {
    await send({ method: "DELETE", path: photoAddress(photo.id), label: "The pantry photo" });
    forgetUploads();
    say("The photo is deleted.");
  });
  return (
    <li className="waiting-photo">
      <StoredPhoto id={photo.id} alt={`Pantry photo from ${taken}`} />
      <span className="row-text">
        <Tag icon={<Clock size={18} />} tone="attention">Waiting for a bot</Tag>
        <span className="soft">{taken}</span>
        <Button look="quiet" label={`Delete photo from ${taken}`} disabled={busy} onClick={remove}>Delete photo</Button>
        <Problem text={problem} />
      </span>
    </li>
  );
}

/** Every way to add food. A photo changes nothing by itself: a bot lists what it shows, and a person accepts that list. */
export function AddFood({ children }: { children: ReactNode }) {
  const waiting = useApi<{ photos: PantryPhoto[] }>("/api/pantry/photos?status=waiting");
  const [progress, setProgress] = useState<{ sent: number; total: number } | null>(null);
  const { busy, problem, run } = useTask();
  const photos = waiting.status === "success" ? waiting.data.photos : [];
  const upload = (files: File[]) => run(async () => {
    setProgress({ sent: 0, total: files.length });
    try {
      await sendPhotos(files, (sent) => setProgress({ sent, total: files.length }));
      say(files.length === 1 ? "The photo is saved for a bot to list." : `${files.length} photos are saved for a bot to list.`);
    } finally {
      setProgress(null);
    }
  });
  return (
    <section className="part" aria-label="Add food">
      <div className="ways">
        {children}
        <FileButton camera disabled={busy} onFiles={upload}>
          <Photo />
          Take a photo
        </FileButton>
        <FileButton multiple disabled={busy} onFiles={upload}>
          <Sending />
          Upload photos
        </FileButton>
      </div>
      <div role="status">
        {progress && <Tag icon={<Sending size={18} />}>Sending photo {Math.min(progress.sent + 1, progress.total)} of {progress.total}</Tag>}
      </div>
      <Problem text={problem} />
      {photos.length > 0 && <ul className="waiting-photos">{photos.map((photo) => <WaitingPhoto key={photo.id} photo={photo} />)}</ul>}
    </section>
  );
}
