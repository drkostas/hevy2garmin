import { Card, Text } from "soma-style";
import { API_BASE } from "../lib/api";

/** Says which server gave no answer and why, on every screen that reads one. */
export function ServerError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <Card>
      <Text variant="body" className="text-danger">Could not read {API_BASE} ({error}).</Text>
    </Card>
  );
}
