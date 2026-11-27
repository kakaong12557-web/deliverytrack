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

function ProductImageElement({
  src,
  alt,
}: {
  src: string;
  alt: string;
}) {
  // eslint-disable-next-line @next/next/no-img-element
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className="h-full w-full object-cover"
    />
  );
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
  return (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted ${className}`}
    >
      {imageUrl ? (
        <ProductImageElement src={imageUrl} alt={alt} />
      ) : (
        <span className="px-2 text-center text-xs text-muted-foreground">
          No image
        </span>
      )}
    </div>
  );
}
