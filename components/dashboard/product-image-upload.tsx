"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { ImagePlus, Upload } from "lucide-react";
import { validateProductImage } from "./product-images";

type ProductImageUploadProps = {
  name: string;
  currentImageUrl?: string | null;
  currentImageAlt?: string;
  className?: string;
};

export function ProductImageUpload({
  name,
  currentImageUrl = null,
  currentImageAlt = "Current product image",
  className = "",
}: ProductImageUploadProps) {
  const inputId = useId();
  const helperId = `${inputId}-help`;
  const errorId = `${inputId}-error`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return;
    }

    const objectUrl = URL.createObjectURL(selectedFile);
    setPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [selectedFile]);

  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return;

    const handleFormReset = () => {
      setSelectedFile(null);
      setValidationError(null);
    };

    form.addEventListener("reset", handleFormReset);
    return () => form.removeEventListener("reset", handleFormReset);
  }, []);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0] ?? null;
    setSelectedFile(file);
    setValidationError(validateProductImage(file));
  };

  const visiblePreviewUrl = validationError
    ? currentImageUrl
    : previewUrl ?? currentImageUrl;
  const fileDescription = selectedFile
    ? selectedFile.name
    : currentImageUrl
      ? "Current image will be kept unless you choose a replacement."
      : "No image selected. Image upload is optional.";

  return (
    <div className={`min-w-0 space-y-1.5 ${className}`}>
      <span className="block text-sm font-medium">Product image (optional)</span>
      <div className="min-w-0">
        <input
          ref={inputRef}
          id={inputId}
          name={name}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif"
          className="peer sr-only"
          onChange={handleFileChange}
          aria-invalid={Boolean(validationError)}
          aria-describedby={validationError ? `${helperId} ${errorId}` : helperId}
        />
        <label
          htmlFor={inputId}
          className="flex min-h-[108px] w-full cursor-pointer items-center gap-3 rounded-lg border border-dashed border-input bg-background p-3 text-left transition hover:border-primary/60 hover:bg-accent/30 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring"
        >
          {visiblePreviewUrl ? (
            <span className="relative size-20 shrink-0 overflow-hidden rounded-md border border-border bg-muted">
              <Image
                src={visiblePreviewUrl}
                alt={selectedFile && !validationError ? selectedFile.name : currentImageAlt}
                fill
                unoptimized
                sizes="80px"
                className="object-contain bg-white p-1"
              />
            </span>
          ) : (
            <span className="flex size-20 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-muted-foreground">
              <ImagePlus className="size-7" aria-hidden="true" />
            </span>
          )}
          <span className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
            <span className="inline-flex min-h-9 items-center gap-2 rounded-md border border-input bg-background px-3 text-sm font-medium shadow-sm">
              <Upload className="size-4" aria-hidden="true" />
              Choose Image
            </span>
            <span className="max-w-full break-all text-xs text-muted-foreground">
              {fileDescription}
            </span>
          </span>
        </label>
      </div>
      <p id={helperId} className="text-xs text-muted-foreground">
        JPG, PNG, WEBP, or AVIF · Maximum 5 MB
      </p>
      {validationError ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
          {validationError}
        </p>
      ) : null}
    </div>
  );
}
