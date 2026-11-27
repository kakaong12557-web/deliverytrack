import { UpdatePasswordForm } from "@/components/update-password-form";

export default function Page() {
  return (
    <div className="flex min-h-svh w-full items-center justify-center px-4 py-8 sm:px-6 md:px-10">
      <div className="w-full max-w-sm min-w-0">
        <UpdatePasswordForm />
      </div>
    </div>
  );
}
