import { useEffect, useMemo, useState } from "react";
import { Archive, Bell, CheckCheck, Clock3, Inbox, LoaderCircle, Mail, Plus, Search, Sparkles, Star, Tag, Trash2, Users, WalletCards } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shell/PageShell";
import { apiGet, apiPost, type Mail as MailMessage } from "@/lib/api";

interface Message extends MailMessage {
  intent?: string;
  labels?: string | null;
  is_starred?: number | null;
  is_important?: number | null;
  snoozed_until?: string | null;
}
interface MailLabel { id: number; name: string; color?: string; }
interface Contact { email: string; name: string; count: number; }
interface Commitment { id: string; email_id: number; subject: string; who: string; direction: string; action: string; due: string | null; date: string; }
interface Stats { counts: Record<string, number>; unreadByFolder: Record<string, number>; labelCounts: Record<string, number>; intentCounts: Record<string, number>; }

const FOLDERS = [
  { id: "inbox", label: "Inbox", icon: Inbox },
  { id: "sent", label: "Sent", icon: Mail },
  { id: "starred", label: "Starred", icon: Star },
  { id: "archive", label: "Archive", icon: Archive },
];
const SMART_VIEWS = [
  { id: "now", label: "Now", count: "NOW" },
  { id: "reply", label: "Needs reply", count: "REPLY" },
  { id: "waiting", label: "Waiting on", count: "WAITING" },
  { id: "receipts", label: "Receipts", count: "RECEIPTS" },
  { id: "subscriptions", label: "Subscriptions", count: "SUBSCRIPTIONS" },
  { id: "snoozed", label: "Snoozed", count: "SNOOZED" },
  { id: "starred", label: "Starred", count: "STARRED" },
];
type Panel = "mail" | "labels" | "contacts" | "commitments";

export function MailPlusWorkspace({ userId, refreshToken, onCompose }: { userId: number; refreshToken: number; onCompose: () => void }) {
  const [folder, setFolder] = useState("inbox");
  const [smartView, setSmartView] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>("mail");
  const [messages, setMessages] = useState<Message[]>([]);
  const [labels, setLabels] = useState<MailLabel[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [stats, setStats] = useState<Stats>({ counts: {}, unreadByFolder: {}, labelCounts: {}, intentCounts: {} });
  const [search, setSearch] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [metaReady, setMetaReady] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const path = smartView
      ? `/mail-plus/views/${userId}/${smartView}`
      : `/mail/${userId}?folder=${encodeURIComponent(folder)}`;
    apiGet<{ messages: Message[] }>(path)
      .then((data) => { if (active) setMessages(data.messages ?? []); })
      .catch(() => { if (active) setMessages([]); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [folder, smartView, userId, refreshToken]);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiGet<Stats>(`/mail-plus/stats/${userId}`),
      apiGet<{ labels: MailLabel[] }>(`/mail-plus/labels/${userId}`),
      apiGet<{ contacts: Contact[] }>(`/mail-plus/contacts/${userId}`),
      apiGet<{ commitments: Commitment[] }>(`/mail-plus/commitments/${userId}`),
    ]).then(([s, l, c, m]) => {
      if (!active) return;
      setStats(s);
      setLabels(l.labels ?? []);
      setContacts(c.contacts ?? []);
      setCommitments(m.commitments ?? []);
      setMetaReady(true);
    }).catch(() => { if (active) toast.error("Some Mail tools could not be loaded"); }).finally(() => {
      if (active) setMetaReady(true);
    });
    return () => { active = false; };
  }, [userId, refreshToken]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return messages;
    return messages.filter((message) => [message.subject, message.from_addr, message.to_addr, message.body].some((value) => (value ?? "").toLowerCase().includes(term)));
  }, [messages, search]);

  async function reloadMeta() {
    const [s, l, c, m] = await Promise.all([
      apiGet<Stats>(`/mail-plus/stats/${userId}`),
      apiGet<{ labels: MailLabel[] }>(`/mail-plus/labels/${userId}`),
      apiGet<{ contacts: Contact[] }>(`/mail-plus/contacts/${userId}`),
      apiGet<{ commitments: Commitment[] }>(`/mail-plus/commitments/${userId}`),
    ]);
    setStats(s);
    setLabels(l.labels ?? []);
    setContacts(c.contacts ?? []);
    setCommitments(m.commitments ?? []);
  }

  async function createLabel() {
    const name = newLabel.trim();
    if (!name || working) return;
    setWorking(true);
    try {
      await apiPost("/mail-plus/labels", { user_id: userId, name });
      setNewLabel("");
      await reloadMeta();
      toast.success("Label created");
    } catch (cause) { toast.error("Could not create label", { description: cause instanceof Error ? cause.message : undefined }); }
    finally { setWorking(false); }
  }

  async function deleteLabel(label: MailLabel) {
    try {
      await apiPost(`/mail-plus/labels/${label.id}/delete`, {});
      await reloadMeta();
      toast.success("Label removed");
    } catch (cause) { toast.error("Could not remove label", { description: cause instanceof Error ? cause.message : undefined }); }
  }

  async function toggleMessageLabel(message: Message, label: MailLabel) {
    const current = (message.labels ?? "").split(",").map((value) => value.trim()).filter(Boolean);
    const next = current.includes(label.name) ? current.filter((value) => value !== label.name) : [...current, label.name];
    try {
      await apiPost(`/mail-plus/messages/${message.id}/labels`, { labels: next });
      setMessages((items) => items.map((item) => item.id === message.id ? { ...item, labels: next.join(",") } : item));
      await reloadMeta();
    } catch (cause) { toast.error("Could not update labels", { description: cause instanceof Error ? cause.message : undefined }); }
  }

  async function messageAction(message: Message, action: "star" | "important" | "snooze", value: number | string | null) {
    try {
      await apiPost(`/mail-plus/messages/${message.id}/action`, { action, value });
      if (action === "star") setMessages((items) => items.map((item) => item.id === message.id ? { ...item, is_starred: value as number } : item));
      if (action === "important") setMessages((items) => items.map((item) => item.id === message.id ? { ...item, is_important: value as number } : item));
      if (smartView === "snoozed" && action === "snooze" && value === null) setMessages((items) => items.filter((item) => item.id !== message.id));
      await reloadMeta();
    } catch (cause) { toast.error("Could not update this message", { description: cause instanceof Error ? cause.message : undefined }); }
  }

  async function classifyInbox() {
    setWorking(true);
    try {
      const result = await apiPost<{ classified: number }>("/mail-plus/ai/classify", { user_id: userId });
      toast.success(`Sorted ${result.classified} messages`);
      const path = smartView ? `/mail-plus/views/${userId}/${smartView}` : `/mail/${userId}?folder=${encodeURIComponent(folder)}`;
      const fresh = await apiGet<{ messages: Message[] }>(path);
      setMessages(fresh.messages ?? []);
      await reloadMeta();
    } catch (cause) { toast.error("Inbox sorting is unavailable", { description: cause instanceof Error ? cause.message : undefined }); }
    finally { setWorking(false); }
  }

  const selectedTitle = smartView ? SMART_VIEWS.find((view) => view.id === smartView)?.label ?? smartView : FOLDERS.find((item) => item.id === folder)?.label ?? folder;

  return (
    <div className="space-y-5 px-5">
      <section>
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="font-display text-lg">Smart views</h2>
          <span className="text-[11px] text-muted-foreground">Your inbox, in focus</span>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
          {SMART_VIEWS.map((view) => (
            <Button key={view.id} size="sm" variant={smartView === view.id ? "default" : "outline"} className="shrink-0" onClick={() => { setSmartView(smartView === view.id ? null : view.id); setPanel("mail"); }}>
              {view.label}<span className="ms-1 rounded-full bg-background/15 px-1.5 text-[10px]">{stats.counts[view.count] ?? 0}</span>
            </Button>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2 border-y border-border/60 py-3">
        {FOLDERS.map((item) => (
          <Button key={item.id} size="sm" variant={!smartView && folder === item.id ? "secondary" : "ghost"} onClick={() => { setFolder(item.id); setSmartView(null); setPanel("mail"); }}>
            <item.icon />{item.label}<span className="text-[10px] opacity-70">{stats.counts[item.id] ?? 0}</span>
          </Button>
        ))}
        <span className="hidden h-6 border-l border-border sm:block" />
        {([
          { id: "mail", label: "Mail", icon: Inbox },
          { id: "labels", label: "Labels", icon: Tag },
          { id: "contacts", label: "People", icon: Users },
          { id: "commitments", label: "Commitments", icon: CheckCheck },
        ] as { id: Panel; label: string; icon: typeof Inbox }[]).map((item) => (
          <Button key={item.id} size="sm" variant={panel === item.id ? "default" : "ghost"} onClick={() => setPanel(item.id)}>
            <item.icon />{item.label}
          </Button>
        ))}
      </div>

      {panel === "mail" ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-2"><h2 className="font-display text-xl">{selectedTitle}</h2><span className="text-xs text-muted-foreground">{filtered.length}</span></div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={classifyInbox} disabled={working}><Sparkles />{working ? "Sorting…" : "Classify"}</Button>
              <Button size="sm" onClick={onCompose}><Plus />Compose</Button>
            </div>
          </div>
          <label className="flex items-center gap-2 rounded-lg border border-border bg-card/60 px-3">
            <Search className="size-4 text-muted-foreground" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search this view" className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
          </label>
          {loading ? <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Loading messages…</div> : filtered.length === 0 ? (
            <EmptyState message={`No messages in ${selectedTitle.toLowerCase()}.`} />
          ) : (
            <div className="space-y-2">
              {filtered.map((message) => {
                const activeLabels = (message.labels ?? "").split(",").map((value) => value.trim()).filter(Boolean);
                const snoozed = Boolean(message.snoozed_until && new Date(message.snoozed_until) > new Date());
                return (
                  <article key={message.id} className={`rounded-xl border bg-card/70 p-3 sm:p-4 ${message.read_flag === 0 ? "border-secondary/35" : "border-border/60"}`}>
                    <div className="flex items-start gap-3">
                      <div className="grid size-10 shrink-0 place-items-center rounded-full border border-secondary/20 bg-secondary/10 font-display text-sm text-secondary">{(message.from_addr.split("@")[0] ?? "C").slice(0, 1).toUpperCase()}</div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0"><p className="truncate text-sm font-semibold">{message.from_addr}</p><p className="truncate text-[11px] text-muted-foreground">{message.to_addr}</p></div>
                          <time className="shrink-0 text-[10px] text-muted-foreground">{new Date(message.created_at).toLocaleDateString()}</time>
                        </div>
                        <p className="mt-2 text-sm font-medium">{message.subject || "(No subject)"}</p>
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{message.body}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {message.intent ? <span className="rounded-md bg-secondary/10 px-2 py-1 text-[10px] text-secondary">{message.intent.replaceAll("_", " ")}</span> : null}
                          {activeLabels.map((label) => <span key={label} className="rounded-md border border-border/60 px-2 py-1 text-[10px] text-muted-foreground">{label}</span>)}
                          {snoozed ? <span className="rounded-md bg-muted px-2 py-1 text-[10px] text-muted-foreground">Snoozed</span> : null}
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1">
                          <Button size="icon" variant="ghost" title={message.is_starred ? "Unstar" : "Star"} aria-label={message.is_starred ? "Unstar message" : "Star message"} onClick={() => messageAction(message, "star", message.is_starred ? 0 : 1)}><Star className={message.is_starred ? "fill-secondary text-secondary" : ""} /></Button>
                          <Button size="icon" variant="ghost" title="Mark important" aria-label="Toggle important" onClick={() => messageAction(message, "important", message.is_important ? 0 : 1)}><Bell className={message.is_important ? "text-secondary" : ""} /></Button>
                          <Button size="icon" variant="ghost" title={snoozed ? "Wake message" : "Snooze one hour"} aria-label={snoozed ? "Wake message" : "Snooze message"} onClick={() => messageAction(message, "snooze", snoozed ? null : new Date(Date.now() + 60 * 60 * 1000).toISOString())}><Clock3 /></Button>
                          {labels.map((label) => (
                            <Button key={label.id} size="sm" variant={activeLabels.includes(label.name) ? "secondary" : "ghost"} onClick={() => toggleMessageLabel(message, label)} title={`Toggle ${label.name}`}><Tag />{label.name}</Button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {panel === "labels" ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><h2 className="font-display text-xl">Labels</h2><p className="text-xs text-muted-foreground">Organize messages across folders and smart views.</p></div>
            <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void createLabel(); }}>
              <input value={newLabel} onChange={(event) => setNewLabel(event.target.value)} placeholder="New label" aria-label="New label name" className="h-9 w-36 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
              <Button type="submit" size="sm" disabled={!newLabel.trim() || working}><Plus />Add</Button>
            </form>
          </div>
          {labels.length === 0 ? <EmptyState message="Create a label to start organizing your messages." /> : (
            <div className="divide-y divide-border/60 rounded-xl border border-border/60 px-4">
              {labels.map((label) => (
                <div key={label.id} className="flex items-center gap-3 py-3">
                  <span className="size-2 rounded-full bg-secondary" />
                  <span className="min-w-0 flex-1 text-sm font-medium">{label.name}</span>
                  <span className="text-xs text-muted-foreground">{stats.labelCounts[label.name] ?? 0} messages</span>
                  <Button size="icon" variant="ghost" title={`Delete ${label.name}`} aria-label={`Delete ${label.name}`} onClick={() => deleteLabel(label)}><Trash2 /></Button>
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">Apply labels from the message list using each label’s name.</p>
        </section>
      ) : null}

      {panel === "contacts" ? (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between"><div><h2 className="font-display text-xl">People</h2><p className="text-xs text-muted-foreground">Addresses from your correspondence</p></div><span className="text-xs text-muted-foreground">{contacts.length} contacts</span></div>
          {contacts.length === 0 ? <EmptyState message="Contacts appear as you send and receive mail." /> : (
            <div className="divide-y divide-border/60 rounded-xl border border-border/60 px-4">
              {contacts.map((contact) => <div key={contact.email} className="flex items-center gap-3 py-3"><div className="grid size-9 place-items-center rounded-full bg-secondary/10 font-display text-secondary">{contact.name.slice(0, 1).toUpperCase()}</div><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{contact.name}</p><p className="truncate text-xs text-muted-foreground">{contact.email}</p></div><span className="text-xs text-muted-foreground">{contact.count} messages</span></div>)}
            </div>
          )}
        </section>
      ) : null}

      {panel === "commitments" ? (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between"><div><h2 className="font-display text-xl">Commitments</h2><p className="text-xs text-muted-foreground">Follow-ups detected from your messages</p></div><span className="text-xs text-muted-foreground">{commitments.length} tracked</span></div>
          {commitments.length === 0 ? <EmptyState message="No follow-ups detected yet. Messages with clear actions or deadlines will appear here." /> : (
            <div className="space-y-2">
              {commitments.map((item) => <article key={item.id} className="rounded-xl border border-border/60 bg-card/60 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-medium text-secondary">{item.direction === "outgoing" ? "You owe" : `${item.who} owes`}</span><span className="text-[11px] text-muted-foreground">{item.due ? `Due ${item.due}` : "No date detected"}</span></div><p className="mt-2 text-sm leading-relaxed">{item.action}</p><p className="mt-2 text-xs text-muted-foreground">{item.subject || "Message"} · {new Date(item.date).toLocaleDateString()}</p></article>)}
            </div>
          )}
        </section>
      ) : null}

      {!metaReady ? <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><LoaderCircle className="size-3 animate-spin" />Updating Mail tools</p> : null}
      <div className="flex items-center gap-2 border-t border-border/50 pt-3 text-[11px] text-muted-foreground"><WalletCards className="size-3.5 text-secondary" />Private, ad-free correspondence</div>
    </div>
  );
}