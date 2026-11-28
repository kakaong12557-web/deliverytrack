"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { secondaryButtonClass } from "./shared";

export function DeliveryProofPhotoLink({ photoPath }: { photoPath: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPhoto = async () => {
    if (signedUrl) return;
    setLoading(true);
    setError(null);

    const { data, error: signedUrlError } = await supabase.storage
      .from("delivery-proofs")
      .createSignedUrl(photoPath, 300);

    if (signedUrlError || !data?.signedUrl) {
      setError(signedUrlError?.message ?? "Unable to open the proof photo.");
    } else {
      setSignedUrl(data.signedUrl);
    }

    setLoading(false);
  };

  if (signedUrl) {
    return (
      <a
        className={secondaryButtonClass}
        href={signedUrl}
        target="_blank"
        rel="noreferrer"
      >
        View proof photo
      </a>
    );
  }

  return (
    <div className="space-y-1">
      <button
        type="button"
        className={secondaryButtonClass}
        onClick={() => void loadPhoto()}
        disabled={loading}
      >
        {loading ? "Preparing photo..." : "Open proof photo"}
      </button>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
