import { FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Image, MessageSquareText, Search, UserRound, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, PageShell } from "@/components/shell/PageShell";
import { apiGet } from "@/lib/api";

interface SearchPerson { id: number; handle: string; display_name: string; verified?: number }
interface SearchPost { id: number; content: string; created_at: string; display_name: string }
interface SearchVideo { id: string; title: string; created_at: string }
interface SearchResults { people: SearchPerson[]; posts: SearchPost[]; videos: SearchVideo[] }

const EMPTY: SearchResults = { people: [], posts: [], videos: [] };

export default function SearchScreen() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResults>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults(EMPTY);
      setSearched(false);
      setLoading(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      apiGet<SearchResults>(`/search/all?q=${encodeURIComponent(q)}`)
        .then((data) => {
          if (!active) return;
          setResults({ people: data.people ?? [], posts: data.posts ?? [], videos: data.videos ?? [] });
          setSearched(true);
        })
        .catch(() => { if (active) setError("Search is temporarily unavailable. Try again."); })
        .finally(() => { if (active) setLoading(false); });
    }, 220);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query]);

  const total = results.people.length + results.posts.length + results.videos.length;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setQuery((value) => value.trim());
  }

  return (
    <PageShell
      icon={Search}
      title="Search Cirkle"
      arabicTitle="بحث"
      tagline="One search across the social operating system"
      intro="Find people, public-square posts, and videos from a single place."
    >
      <form onSubmit={submit} className="flex gap-2">
        <label className="flex min-w-0 flex-1 items-center gap-3 rounded-lg border border-border bg-card/70 px-4 focus-within:ring-2 focus-within:ring-ring">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input
            aria-label="Search people, posts, and videos"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search a name, topic, or title"
            className="h-12 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </label>
        <Button type="submit" size="icon" aria-label="Search"><Search /></Button>
      </form>

      {loading ? <p className="py-2 text-sm text-muted-foreground">Searching the Cirkle…</p> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {searched && !loading ? (
        <div className="flex items-baseline justify-between border-b border-border/60 pb-3">
          <h2 className="font-display text-xl">Results</h2>
          <span className="text-xs text-muted-foreground">{total} across {Number(results.people.length > 0) + Number(results.posts.length > 0) + Number(results.videos.length > 0)} pillars</span>
        </div>
      ) : null}

      {searched && !loading && total === 0 ? <EmptyState message={`No matches for “${query.trim()}”. Try a name or a broader topic.`} /> : null}

      {results.people.length > 0 ? (
        <section>
          <h2 className="mb-2 flex items-center gap-2 font-display text-xl"><UserRound className="size-4 text-secondary" /> People <span className="font-sans text-xs text-muted-foreground">{results.people.length}</span></h2>
          <div className="divide-y divide-border/60 rounded-xl border border-border/60 px-4">
            {results.people.map((person) => (
              <div key={person.id} className="flex items-center gap-3 py-3">
                <div className="grid size-10 place-items-center rounded-full bg-secondary/10 font-display text-secondary">{person.display_name.slice(0, 1).toUpperCase()}</div>
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{person.display_name}</p><p className="truncate text-xs text-muted-foreground">@{person.handle}</p></div>
                {person.verified ? <span className="text-[10px] text-secondary">Verified</span> : null}
                <Button asChild size="icon" variant="ghost" aria-label={`Open ${person.display_name}`}><Link to="/friends"><ArrowUpRight /></Link></Button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {results.posts.length > 0 ? (
        <section>
          <h2 className="mb-2 flex items-center gap-2 font-display text-xl"><MessageSquareText className="size-4 text-secondary" /> Midan <span className="font-sans text-xs text-muted-foreground">{results.posts.length}</span></h2>
          <div className="space-y-2">
            {results.posts.map((post) => (
              <Link key={post.id} to="/midan" className="block rounded-xl border border-border/60 bg-card/60 p-4 transition hover:border-secondary/40">
                <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground"><span className="truncate font-medium text-foreground">{post.display_name}</span><time>{new Date(post.created_at).toLocaleDateString()}</time></div>
                <p className="mt-2 line-clamp-3 text-sm leading-relaxed">{post.content}</p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {results.videos.length > 0 ? (
        <section>
          <h2 className="mb-2 flex items-center gap-2 font-display text-xl"><Video className="size-4 text-secondary" /> Mashahd <span className="font-sans text-xs text-muted-foreground">{results.videos.length}</span></h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {results.videos.map((video) => (
              <Link key={video.id} to="/mashahd" className="flex items-start gap-3 rounded-xl border border-border/60 bg-card/60 p-4 transition hover:border-secondary/40">
                <Image className="mt-0.5 size-4 shrink-0 text-secondary" />
                <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{video.title}</p><time className="mt-1 block text-xs text-muted-foreground">{new Date(video.created_at).toLocaleDateString()}</time></div>
                <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </PageShell>
  );
}