import { useEffect, useState } from "react";
import { Check, MapPin, UserPlus, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState, PageShell, StatTile } from "@/components/shell/PageShell";
import { apiGet, apiPost } from "@/lib/api";
import { getMe } from "@/lib/session";

interface Person {
  id: number;
  handle: string;
  display_name: string;
  city?: string;
  country?: string;
  verified?: number;
  avatar_cid?: string | null;
}

interface FriendRequest extends Omit<Person, "id"> {
  user_id: number;
  created_at: string;
}

function PersonRow({
  person,
  detail,
  action,
}: {
  person: Person;
  detail?: string;
  action: React.ReactNode;
}) {
  const initials = person.display_name.trim().slice(0, 1).toUpperCase() || "C";
  return (
    <div className="flex items-center gap-3 py-3">
      <div className="grid size-11 shrink-0 place-items-center rounded-full border border-secondary/25 bg-secondary/10 font-display text-lg text-secondary">
        {initials}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-sm font-semibold">{person.display_name}</p>
          {person.verified ? <span className="text-[10px] text-secondary" aria-label="Verified">●</span> : null}
        </div>
        <p className="truncate text-xs text-muted-foreground">@{person.handle}</p>
        {detail ? <p className="mt-1 flex items-center gap-1 truncate text-[11px] text-muted-foreground"><MapPin className="size-3" />{detail}</p> : null}
      </div>
      {action}
    </div>
  );
}

export default function FriendsScreen() {
  const [friends, setFriends] = useState<Person[]>([]);
  const [incoming, setIncoming] = useState<FriendRequest[]>([]);
  const [outgoing, setOutgoing] = useState<FriendRequest[]>([]);
  const [suggestions, setSuggestions] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const me = getMe();

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    Promise.all([
      apiGet<{ friends: Person[] }>(`/friends?user_id=${me}`),
      apiGet<{ incoming: FriendRequest[]; outgoing: FriendRequest[] }>(`/friends/requests?user_id=${me}`),
      apiGet<{ suggestions: Person[] }>(`/friends/suggestions?user_id=${me}`),
    ]).then(([f, r, s]) => {
      if (!active) return;
      setFriends(f.friends ?? []);
      setIncoming(r.incoming ?? []);
      setOutgoing(r.outgoing ?? []);
      setSuggestions(s.suggestions ?? []);
    }).catch(() => {
      if (active) setError("Friends are temporarily unavailable. Try again in a moment.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [me, reload]);

  async function updateFriendship(action: "request" | "accept" | "remove", targetId: number) {
    const key = `${action}-${targetId}`;
    setBusyKey(key);
    try {
      const path = action === "request" ? "/friends/request" : action === "accept" ? "/friends/accept" : "/friends/remove";
      await apiPost(path, action === "accept" ? { user_id: me, target_id: targetId } : { user_id: me, target_id: targetId });
      toast.success(action === "request" ? "Request sent" : action === "accept" ? "Connection added" : "Request removed");
      setReload((v) => v + 1);
    } catch (cause) {
      toast.error("Could not update this connection", { description: cause instanceof Error ? cause.message : undefined });
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <PageShell
      icon={Users}
      title="Friends"
      arabicTitle="الأصدقاء"
      tagline="Your circle, built by mutual choice"
      intro="Find people, respond to requests, and keep your connections in one place."
    >
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <StatTile label="Friends" value={friends.length} hint="Connected" />
        <StatTile label="Requests" value={incoming.length} hint="Waiting for you" />
        <StatTile label="Suggested" value={suggestions.length} hint="People to know" />
      </div>

      {error ? <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</div> : null}
      {loading ? <div className="py-8 text-center text-sm text-muted-foreground">Loading your circle…</div> : null}

      {!loading && incoming.length > 0 ? (
        <section className="space-y-2">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-xl">Requests for you</h2>
            <span className="text-xs text-muted-foreground">{incoming.length}</span>
          </div>
          <div className="divide-y divide-border/60 rounded-xl border border-border/60 px-4">
            {incoming.map((request) => (
              <PersonRow
                key={request.user_id}
                person={{ ...request, id: request.user_id }}
                action={(
                  <div className="flex shrink-0 gap-1">
                    <Button size="sm" onClick={() => updateFriendship("accept", request.user_id)} disabled={busyKey === `accept-${request.user_id}`}>
                      <Check /> Accept
                    </Button>
                    <Button size="icon" variant="ghost" aria-label={`Remove request from ${request.display_name}`} title="Remove request" onClick={() => updateFriendship("remove", request.user_id)} disabled={busyKey === `remove-${request.user_id}`}>
                      <X />
                    </Button>
                  </div>
                )}
              />
            ))}
          </div>
        </section>
      ) : null}

      <div className="grid gap-8 lg:grid-cols-2">
        <section>
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="font-display text-xl">Your friends</h2>
            <span className="text-xs text-muted-foreground">{friends.length} connected</span>
          </div>
          {loading ? null : friends.length ? (
            <div className="divide-y divide-border/60 rounded-xl border border-border/60 px-4">
              {friends.map((friend) => (
                <PersonRow
                  key={friend.id}
                  person={friend}
                  detail={[friend.city, friend.country].filter(Boolean).join(", ") || undefined}
                  action={<Button size="sm" variant="outline" onClick={() => updateFriendship("remove", friend.id)} disabled={busyKey === `remove-${friend.id}`}>Connected</Button>}
                />
              ))}
            </div>
          ) : <EmptyState message="Your circle is ready when you are. Add someone from the suggestions." />}
        </section>

        <section>
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="font-display text-xl">People you may know</h2>
            <span className="text-xs text-muted-foreground">{suggestions.length} nearby</span>
          </div>
          {loading ? null : suggestions.length ? (
            <div className="divide-y divide-border/60 rounded-xl border border-border/60 px-4">
              {suggestions.map((person) => (
                <PersonRow
                  key={person.id}
                  person={person}
                  detail={[person.city, person.country].filter(Boolean).join(", ") || undefined}
                  action={<Button size="sm" variant="secondary" onClick={() => updateFriendship("request", person.id)} disabled={busyKey === `request-${person.id}`}><UserPlus /> Connect</Button>}
                />
              ))}
            </div>
          ) : <EmptyState message="You’re all caught up with everyone available right now." />}
        </section>
      </div>

      {outgoing.length > 0 ? (
        <section>
          <h2 className="mb-2 font-display text-xl">Sent requests</h2>
          <div className="divide-y divide-border/60 rounded-xl border border-border/60 px-4">
            {outgoing.map((request) => (
              <PersonRow key={request.user_id} person={{ ...request, id: request.user_id }} action={<Button size="sm" variant="outline" onClick={() => updateFriendship("remove", request.user_id)} disabled={busyKey === `remove-${request.user_id}`}>Cancel</Button>} />
            ))}
          </div>
        </section>
      ) : null}
    </PageShell>
  );
}