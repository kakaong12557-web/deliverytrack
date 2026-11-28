import Image from "next/image";
import { useEffect, useState } from "react";
import type { createClient } from "@/lib/supabase/client";

type BrowserSupabaseClient = ReturnType<typeof createClient>;

export const PRODUCT_IMAGE_BUCKET = "product-images";
export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024;

const extensionByMimeType: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

export function validateProductImage(file: File | null): string | null {
  if (!file) return null;

  if (!extensionByMimeType[file.type]) {
    return "Choose a JPG, PNG, WEBP, or AVIF image.";
  }

  if (file.size > MAX_PRODUCT_IMAGE_BYTES) {
    return "Product images must be 5 MB or smaller.";
  }

  return null;
}

export async function uploadProductImage(
  supabase: BrowserSupabaseClient,
  file: File,
): Promise<string> {
  const validationError = validateProductImage(file);
  if (validationError) throw new Error(validationError);

  const extension = extensionByMimeType[file.type];
  const path = `products/${crypto.randomUUID()}.${extension}`;

  const { data, error } = await supabase.storage
    .from(PRODUCT_IMAGE_BUCKET)
    .upload(path, file, {
      cacheControl: "3600",
      contentType: file.type,
      upsert: false,
    });

  if (error) throw error;
  return data.path;
}

export async function removeProductImage(
  supabase: BrowserSupabaseClient,
  path: string,
): Promise<void> {
  const { error } = await supabase.storage
    .from(PRODUCT_IMAGE_BUCKET)
    .remove([path]);

  if (error) throw error;
}

export function getProductImageUrl(
  supabase: BrowserSupabaseClient,
  path: string | null,
): string | null {
  if (!path) return null;

  return supabase.storage
    .from(PRODUCT_IMAGE_BUCKET)
    .getPublicUrl(path).data.publicUrl;
}

export function ProductImageView({
  imageUrl,
  alt,
  className = "",
}: {
  imageUrl: string | null;
  alt: string;
  className?: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [imageUrl]);

  const showImage = Boolean(imageUrl) && !imageFailed;

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted/50 ${className}`}
    >
      {showImage ? (
        <Image
          src={imageUrl!}
          alt={alt}
          fill
          unoptimized
          sizes="(max-width: 640px) 96px, 320px"
          onError={() => setImageFailed(true)}
          className="object-contain bg-white p-3"
        />
      ) : (
        <span className="px-2 text-center text-xs text-muted-foreground">
          {imageUrl ? "Image unavailable" : "No image uploaded"}
        </span>
      )}
    </div>
  );
}
