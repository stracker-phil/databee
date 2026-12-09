/** The slug of every saved connection: the name an address starts with (`databee://<slug>/…`). */
import { Group, TextField } from "@burrow/ui";
import { useState } from "react";
import { api, toAppError, type RecentConnection } from "../../api";
import { useApiResult } from "../../lib/useApiResult";
import { fail, useStore } from "../../state/store";

const title = (recent: RecentConnection) => recent.spec.name ?? `${recent.spec.database ?? "no database"} on ${recent.account}`;

const NO_RECENTS: RecentConnection[] = [];

export function ConnectionSlugs() {
  const listed = useApiResult("recents", api.listRecents, { onError: (e) => fail(e, "Could not list saved connections") });
  const [renamed, setRenamed] = useState<Record<string, string>>({});
  const recents = (listed.data ?? NO_RECENTS).map((r) => (r.identity in renamed ? { ...r, slug: renamed[r.identity] } : r));

  /** Rust's message when it refuses the slug, which stays in the field below it. */
  const rename = async (recent: RecentConnection, slug: string) => {
    try {
      await useStore.getState().renameConnectionSlug(recent.identity, slug);
      setRenamed((slugs) => ({ ...slugs, [recent.identity]: slug }));
    } catch (e) {
      return toAppError(e).message;
    }
  };

  return (
    <Group title="Addresses" anchor="connections-addresses" list>
      {recents.length === 0 && <p className="muted">No saved connections yet.</p>}
      {recents.map((r) => (
        <TextField
          key={r.identity}
          label={title(r)}
          description={`databee://${r.slug}/… · a-z, 0-9 and hyphens, unique`}
          value={r.slug}
          required
          onCommit={(slug) => rename(r, slug.trim())}
        />
      ))}
    </Group>
  );
}
