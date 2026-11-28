export const dynamic = "force-dynamic";
import Link from "next/link";
import { redirect } from "next/navigation";
import { familyDisplayNames, firstName } from "@/lib/first-name";
import { Badge } from "@/components/ui/badge";
import { DetailItem, DetailList } from "@/components/ui/detail";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getHomeContext } from "@/lib/data";
import {
  currentReaderLabels,
  originalReaderLabels,
  wasCorrected,
} from "@/lib/domain/corrections";
import { upcomingSessionDay } from "@/lib/domain/session-presentation";
import { sessionDateKey } from "@/lib/domain/sessions";
import { dateInTimezone } from "@/lib/domain/timezones";
import { BookSpine } from "@/components/book-spine";
import type { ReadingSession } from "@/lib/types";

export default async function HomePage() {
  const home = await getHomeContext();
  if (!home.user) redirect("/login");
  if (!home.member) redirect("/onboarding");

  const memberNames = familyDisplayNames(home.readers);

  const next = home.nextSession;
  const assignments = home.assignments;
  const books = home.sessionBooks;
  const today = dateInTimezone(new Date(), home.timezone);
  const nextIsTonight = next ? sessionDateKey(next.scheduledFor) === today : false;
  const tonightPanel = (
    <TonightElsewhere
      sessions={home.tonight}
      readerNames={(sessionId) =>
        currentReaderLabels({ assignments, memberNames, sessionId })
      }
      showEmpty={!nextIsTonight}
    />
  );
  const corrected = next
    ? wasCorrected({
        assignments: home.assignments,
        corrections: home.corrections,
        sessionId: next.id,
      })
    : false;

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-8">
        <section className="animate-rise max-w-2xl">
          <p className="font-display text-2xl text-primary md:text-3xl">
            Good evening, {firstName(home.member.displayName)}
          </p>
          <p className="mt-1 text-muted-foreground">
            {home.family?.name} · reading with{" "}
            {home.kids.map((k) => k.name).join(" & ") || "your kids"}
          </p>
        </section>

        {!nextIsTonight && tonightPanel}

        <section className="story-panel animate-rise-delay mt-6 rounded-2xl p-6 md:p-8">
          {next ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="bg-primary text-primary-foreground hover:bg-primary">
                  Your next night
                </Badge>
                {corrected && <Badge variant="outline">Corrected record</Badge>}
              </div>
              <h1 className="font-display mt-4 text-3xl tracking-tight md:text-4xl">
                {upcomingSessionDay(next.scheduledFor, home.timezone)} at{" "}
                {next.scheduledFor.slice(11, 16)}
              </h1>
              <DetailList className="mt-5 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] sm:gap-x-8">
                <DetailItem label="Reader">
                  <span className="text-lg">
                    {currentReaderLabels({
                      assignments,
                      memberNames,
                      sessionId: next.id,
                    }).join(", ")}
                  </span>
                  {corrected && (
                    <span className="mt-1 block text-sm font-normal text-muted-foreground">
                      Originally{" "}
                      {originalReaderLabels({
                        assignments,
                        memberNames,
                        sessionId: next.id,
                      }).join(", ")}
                    </span>
                  )}
                </DetailItem>
                <DetailItem label="Books lined up">
                  {books.length > 0 ? (
                    <ul
                      className="shelf mt-1 md:w-fit md:max-w-full"
                      aria-label="Books lined up"
                    >
                      {books.map((b) => {
                        const book = b.bookId
                          ? home.books.find((x) => x.id === b.bookId)
                          : undefined;
                        return book ? (
                          <BookSpine key={b.id} book={book} />
                        ) : (
                          <BookSpine
                            key={b.id}
                            linked={false}
                            book={{
                              id: b.id,
                              title: b.titleFreeform ?? "Untitled",
                              authors: [],
                            }}
                          />
                        );
                      })}
                    </ul>
                  ) : (
                    <span className="text-sm font-normal text-muted-foreground">
                      None yet. Choose books ahead of time or log them after reading.
                    </span>
                  )}
                </DetailItem>
              </DetailList>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href={`/sessions/${next.id}`}
                  className={cn(buttonVariants(), "animate-glow")}
                >
                  Open session
                </Link>
                <Link
                  href="/dashboard"
                  className={buttonVariants({ variant: "outline" })}
                >
                  View reading stats
                </Link>
              </div>
            </>
          ) : (
            <>
              <h1 className="font-display text-3xl tracking-tight">
                No upcoming night assigned to you
              </h1>
              <p className="mt-3 text-muted-foreground">
                Check the family schedule or ask an owner to add you to the rotation.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link href="/schedule" className={buttonVariants()}>
                  Review schedule
                </Link>
                <Link
                  href="/dashboard"
                  className={buttonVariants({ variant: "outline" })}
                >
                  View reading stats
                </Link>
              </div>
            </>
          )}
        </section>

        {nextIsTonight && tonightPanel}
      </main>
    </div>
  );
}

const formatReaders = (names: string[]) =>
  names.length === 0
    ? "Someone"
    : names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(", ")} & ${names.at(-1)}`;

/**
 * Tonight's family nights that belong to someone else, so a member whose turn it
 * isn't can still see who is reading. With `showEmpty`, a family with nothing
 * scheduled tonight says so.
 */
function TonightElsewhere({
  sessions,
  readerNames,
  showEmpty,
}: {
  sessions: ReadingSession[];
  readerNames: (sessionId: string) => string[];
  showEmpty: boolean;
}) {
  if (sessions.length === 0) {
    if (!showEmpty) return null;
    return (
      <section className="animate-rise-delay mt-6 rounded-2xl border border-dashed border-border px-5 py-4">
        <p className="text-muted-foreground">No reading night is scheduled tonight.</p>
      </section>
    );
  }
  return (
    <section
      aria-label="Tonight"
      className="story-panel animate-rise-delay mt-6 flex flex-col gap-4 rounded-2xl p-5 md:p-6"
    >
      {sessions.map((session) => {
        const readers = formatReaders(readerNames(session.id));
        const done = session.status === "completed";
        return (
          <div
            key={session.id}
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <div>
              <Badge variant="outline">Tonight</Badge>
              <p className="font-display mt-2 text-2xl tracking-tight">
                {done ? `${readers} read tonight` : `${readers}’s night to read`}
              </p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {done ? "Logged" : `At ${session.scheduledFor.slice(11, 16)}`}
              </p>
            </div>
            <Link
              href={`/sessions/${session.id}`}
              className={buttonVariants({ variant: "outline" })}
            >
              View night
            </Link>
          </div>
        );
      })}
    </section>
  );
}
