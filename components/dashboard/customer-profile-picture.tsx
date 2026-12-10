"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { ImagePlus, Upload, UserRound } from "lucide-react";
import type { createClient } from "@/lib/supabase/client";

type BrowserSupabaseClient = ReturnType<typeof createClient>;

const allowedExtensions = new Set(["jpg", "jpeg", "png", "webp", "avif"]);
const allowedMimeTypes = new Set([
  "image/jpeg",
  "image/jpg",
  "image/pjpeg",
  "image/png",
  "image/webp",
  "image/avif",
]);

function getProfilePictureExtension(file: File): string | null {
  const mimeExtension: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/pjpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/avif": "avif",
  };
  const byMime = mimeExtension[file.type.toLowerCase()];
  if (byMime) return byMime;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return allowedExtensions.has(extension) ? (extension === "jpeg" ? "jpg" : extension) : null;
}

export function validateCustomerProfilePicture(file: File | null): string | null {
  if (!file) return null;
  if (!getProfilePictureExtension(file)) {
    return "Choose a JPG, PNG, WEBP, or AVIF profile picture.";
  }
  if (file.size > 5 * 1024 * 1024) {
    return "Profile pictures must be 5 MB or smaller.";
  }
  return null;
}

export async function uploadCustomerProfilePicture(
  supabase: BrowserSupabaseClient,
  userId: string,
  file: File,
): Promise<string> {
  const validationError = validateCustomerProfilePicture(file);
  if (validationError) throw new Error(validationError);

  const normalizedExtension = getProfilePictureExtension(file);
  if (!normalizedExtension) throw new Error("Choose a JPG, PNG, WEBP, or AVIF profile picture.");
  const mimeTypeByExtension: Record<string, string> = {
    jpg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    avif: "image/avif",
  };
  const contentType = mimeTypeByExtension[normalizedExtension];

  const path = `${userId}/${crypto.randomUUID()}.${normalizedExtension}`;
  const { data, error } = await supabase.storage
    .from("customer-profile-pictures")
    .upload(path, file, {
      cacheControl: "3600",
      contentType,
      upsert: false,
    });

  if (error) throw error;
  return data.path;
}

export function CustomerProfilePictureField({
  imageUrl,
  selectedFile,
  validationError,
  editing,
  removeCurrent,
  onFileChange,
  onValidationError,
  onRemoveCurrent,
  className = "",
}: {
  imageUrl: string | null;
  selectedFile: File | null;
  validationError: string | null;
  editing: boolean;
  removeCurrent: boolean;
  onFileChange: (file: File | null) => void;
  onValidationError: (message: string | null) => void;
  onRemoveCurrent: () => void;
  className?: string;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  const shownImage = selectedFile ? previewUrl : removeCurrent ? null : imageUrl;

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0] ?? null;
    const message = validateCustomerProfilePicture(file);
    onValidationError(message);
    if (message) {
      onFileChange(null);
      event.currentTarget.value = "";
      return;
    }
    onFileChange(file);
  };

  const clearSelection = () => {
    onFileChange(null);
    onValidationError(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  return (
    <div className={`min-w-0 space-y-2 ${className}`}>
      <p className="text-sm font-medium">Profile picture (optional)</p>
      <div className="flex flex-col gap-3 rounded-xl border border-dashed border-input bg-background p-3 sm:flex-row sm:items-center">
        <div className="relative flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#d8bc98] bg-muted shadow-sm ring-2 ring-[#d8bc98]/80 ring-offset-2 ring-offset-card">
          {shownImage ? (
            <Image
              src={shownImage}
              alt="Customer profile picture preview"
              fill
              unoptimized
              sizes="80px"
              className="rounded-full object-cover object-center"
            />
          ) : (
            <UserRound className="size-9 text-muted-foreground" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          {editing ? (
            <>
              <input
                ref={inputRef}
                id={inputId}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif"
                className="sr-only"
                onChange={handleChange}
                aria-invalid={Boolean(validationError)}
              />
              <label
                htmlFor={inputId}
                className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-input bg-background px-4 py-2 text-sm font-medium shadow-sm transition hover:bg-accent sm:w-fit"
              >
                {selectedFile ? <ImagePlus className="size-4" /> : <Upload className="size-4" />}
                {selectedFile ? "Change Image" : "Choose Image"}
              </label>
              <p className="break-all text-xs text-muted-foreground">
                {selectedFile?.name ?? (removeCurrent ? "Profile picture will be removed." : imageUrl ? "Current profile picture" : "No picture selected.")}
              </p>
              <div className="flex flex-wrap gap-2">
                {selectedFile ? (
                  <button type="button" onClick={clearSelection} className="text-xs font-medium text-muted-foreground underline">
                    Clear selected image
                  </button>
                ) : imageUrl && !removeCurrent ? (
                  <button type="button" onClick={onRemoveCurrent} className="text-xs font-medium text-destructive underline">
                    Remove profile picture
                  </button>
                ) : removeCurrent ? (
                  <button type="button" onClick={onRemoveCurrent} className="text-xs font-medium text-muted-foreground underline">
                    Keep current picture
                  </button>
                ) : null}
              </div>
            </>
          ) : (
            <p className="break-all text-sm text-muted-foreground">
              {imageUrl ? "Your profile picture" : "No profile picture uploaded."}
            </p>
          )}
          <p className="text-xs text-muted-foreground">JPG, PNG, WEBP, or AVIF · Maximum 5 MB</p>
          {validationError ? (
            <p role="alert" className="text-xs font-medium text-destructive">{validationError}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
