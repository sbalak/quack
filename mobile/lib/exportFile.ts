import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import { exportText } from "./api";

async function saveJsonFile(text: string, filename: string, dialogTitle: string) {
  if (Platform.OS === "web") {
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return;
  }
  const file = new File(Paths.cache, filename);
  if (file.exists) file.delete();
  file.create();
  file.write(text);
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("Sharing is not available on this device.");
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: "application/json",
    UTI: "public.json",
    dialogTitle,
  });
}

/** Download GET /v1/export. Web saves a file; native opens the share sheet. */
export async function downloadExport() {
  const text = await exportText();
  await saveJsonFile(text, "quack-export.json", "Export Quack");
}

/** Save an already-fetched JSON payload (e.g. reset backup). */
export async function downloadJsonBackup(payload: unknown, filename = "quack-backup.json") {
  const text = typeof payload === "string" ? payload : JSON.stringify(payload, null, 2);
  await saveJsonFile(text, filename, "Quack backup");
}
