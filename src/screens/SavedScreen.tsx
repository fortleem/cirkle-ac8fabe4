import { useEffect, useState } from "react";
import { Bookmark, BookmarkX, Clock3 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState, PageShell } from "@/components/shell/PageShell";
import { apiGet, apiPost, type MidanPost } from "@/lib/api";
import { getMe } from "@/lib/session";

interface SavedPost extends MidanPost {
  saved_at: string;
}

export default function SavedScreen() {
  const [posts, setPosts] = useState<SavedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [removing, setRemoving] = useState<number | null>(null);
  const [reload, setReload] = useState(0);
  const me = getMe();

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiGet<{ posts: SavedPost[] }>(`/saved?user_id=${me}`)
      .then((data) => { if (active) setPosts(data.posts ?? []); })
      .catch(() => { if (active) setPosts([]); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [me, reload]);

  async function removeSaved(post: SavedPost) {
    setRemoving(post.id);
    try {
      await apiPost(`/posts/${post.id}/save`, { user_id: me });
      setPosts((items) => items.filter((item) => item.id !== post.id));
      toast.success("Removed from saved items");
    } catch (cause) {
      toast.error("Could not remove this post", { description: cause instanceof Error ? cause.message : undefined });
      setReload((v) => v + 1);
    } finally {
      setRemoving(null);
    }
  }

  return (
    <PageShell
      icon={Bookmark}
      title="Saved"
      arabicTitle="المحفوظات"
      tagline="A quiet shelf across your Cirkle"
      intro="Posts you save from the public square stay together here, ready when you want to return."
    >
      <div className="flex items-center justify-between border-b border-border/60 pb-3">
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Bookmark className="size-4 text-secondary" /> {posts.length} saved {posts.length === 1 ? "item" : "items"}</div>
        <Button size="sm" variant="outline" onClick={() => setReload((v) => v + 1)} disabled={loading}><Clock3 /> Refresh</Button>
      </div>

      {loading ? <div className="py-10 text-center text-sm text-muted-foreground">Loading saved items…</div> : posts.length === 0 ? (
        <EmptyState message="Nothing saved yet. Save a post from Midan and it will appear here." />
      ) : (
        <div className="space-y-3">
          {posts.map((post) => (
            <article key={post.id} className="rounded-xl border border-border/60 bg-card/60 p-4 sm:p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground">{post.display_name}</span>
                    <span>@{post.handle}</span>
                    <span>·</span>
                    <time dateTime={post.created_at}>{new Date(post.created_at).toLocaleDateString()}</time>
                  </div>
                  <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed">{post.content}</p>
                  {post.hashtags ? <p className="mt-3 text-xs text-secondary">{post.hashtags}</p> : null}
                </div>
                <Button size="icon" variant="ghost" aria-label={`Unsave post by ${post.display_name}`} title="Remove from saved" onClick={() => removeSaved(post)} disabled={removing === post.id}>
                  <BookmarkX />
                </Button>
              </div>
              <div className="mt-4 border-t border-border/50 pt-3 text-[11px] text-muted-foreground">
                Saved {new Date(post.saved_at).toLocaleDateString()}
              </div>
            </article>
          ))}
        </div>
      )}
    </PageShell>
  );
}