import { File, Paths } from "expo-file-system";

/** The address of the server, in a file of the app. The password is never written down. */
const file = new File(Paths.document, "server.txt");

export function readAddress(): string | null {
  try {
    return file.exists ? file.textSync() || null : null;
  } catch {
    return null;
  }
}

export function keepAddress(base: string): void {
  file.writeSync(base);
}
