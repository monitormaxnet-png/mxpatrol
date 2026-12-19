import { isValidCoordinate } from "@/lib/demoCheckpoints";
import { normalizeNfcUid } from "@/lib/nfcUid";

export type EditableCheckpoint = {
  id: string;
  company_id: string;
  name: string;
  nfc_tag_id: string | null;
  location_lat: number | null;
  location_lng: number | null;
  site_id: string | null;
  data_log_enabled: boolean | null;
  data_log_label: string | null;
  status: string | null;
};

export type CheckpointEditForm = {
  name: string;
  nfc_tag_id: string;
  location_lat: string;
  location_lng: string;
  site_id: string;
  data_log_enabled: boolean;
  data_log_label: string;
};

export type CheckpointPatch = Partial<{
  name: string;
  nfc_tag_id: string;
  location_lat: number | null;
  location_lng: number | null;
  site_id: string | null;
  data_log_enabled: boolean;
  data_log_label: string | null;
  data_log_form_id: null;
}>;

export const checkpointToForm = (cp: EditableCheckpoint): CheckpointEditForm => ({
  name: cp.name,
  nfc_tag_id: normalizeNfcUid(cp.nfc_tag_id),
  location_lat: cp.location_lat?.toString() ?? "",
  location_lng: cp.location_lng?.toString() ?? "",
  site_id: cp.site_id ?? "",
  data_log_enabled: Boolean(cp.data_log_enabled),
  data_log_label: cp.data_log_label ?? "",
});

/**
 * Validates an edit and returns only the fields that changed, so untouched values (and the
 * database guards attached to them, such as the demo location guard) are never rewritten.
 */
export function buildCheckpointPatch(cp: EditableCheckpoint, form: CheckpointEditForm):
  | { ok: true; patch: CheckpointPatch; previous: Record<string, unknown> }
  | { ok: false; error: string } {
  const name = form.name.trim();
  if (!name) return { ok: false, error: "Checkpoint name is required" };

  const latText = form.location_lat.trim();
  const lngText = form.location_lng.trim();
  let lat: number | null = null;
  let lng: number | null = null;
  if (latText || lngText) {
    lat = latText ? Number(latText) : NaN;
    lng = lngText ? Number(lngText) : NaN;
    if (!isValidCoordinate(lat, lng)) return { ok: false, error: "Enter a valid latitude and longitude, or clear both" };
  }

  const currentUid = normalizeNfcUid(cp.nfc_tag_id);
  const uid = normalizeNfcUid(form.nfc_tag_id);
  if (currentUid && !uid) return { ok: false, error: "An assigned NFC tag can be replaced but not removed" };
  if (uid !== currentUid && !/^[a-f0-9]{8,20}$/.test(uid)) return { ok: false, error: "NFC tag ID must be 8 to 20 hexadecimal characters" };

  const patch: CheckpointPatch = {};
  const previous: Record<string, unknown> = {};
  const change = <K extends keyof CheckpointPatch>(key: K, next: CheckpointPatch[K], before: unknown) => {
    if (next === before) return;
    patch[key] = next;
    previous[key] = before;
  };
  change("name", name, cp.name);
  change("nfc_tag_id", uid, currentUid);
  change("location_lat", lat, cp.location_lat ?? null);
  change("location_lng", lng, cp.location_lng ?? null);
  change("site_id", form.site_id || null, cp.site_id ?? null);
  change("data_log_enabled", form.data_log_enabled, Boolean(cp.data_log_enabled));
  change("data_log_label", form.data_log_enabled ? (form.data_log_label.trim() || "Datalog") : null, cp.data_log_label ?? null);
  if (patch.data_log_enabled === false) patch.data_log_form_id = null;
  return { ok: true, patch, previous };
}
