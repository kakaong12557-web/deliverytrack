import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

export function EnvVarWarning() {
  return (
    <div className="flex max-w-full flex-wrap items-center justify-end gap-2">
      <Badge variant="outline" className="max-w-full whitespace-normal text-center font-normal">
        Supabase environment variables required
      </Badge>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled>
          Sign in
        </Button>
        <Button size="sm" disabled>
          Sign up
        </Button>
      </div>
    </div>
  );
}
