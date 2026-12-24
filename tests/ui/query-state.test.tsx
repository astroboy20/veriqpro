/**
 * Feature: veri-q-pro, Property UI-1 (Task 16.1): for any RTK Query lifecycle
 * state, QueryState renders exactly one of spinner/skeleton (pending),
 * error banner with retry (rejected), empty state (fulfilled-empty), or
 * content (fulfilled). Server-rendered assertions (no DOM needed).
 */
import fc from "fast-check";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { QueryState } from "@/components/ui/query-state";

const alnum = fc.string({ minLength: 3, maxLength: 16 }).filter((s) => /^[A-Za-z0-9 ]+$/.test(s));

describe("Property UI-1: QueryState renders one subtree per RTK state", () => {
  it("pending renders the skeleton, not error/empty/content", () => {
    const html = renderToString(
      <QueryState<string> isLoading data={undefined} skeletonVariant="card">
        {(d) => <span>fulfilled-{d}</span>}
      </QueryState>,
    );
    expect(html).toContain("animate-pulse");
    expect(html).not.toContain("fulfilled-");
  });

  it("rejected renders the error message with a retry affordance", () => {
    fc.assert(
      fc.property(alnum, (message) => {
        const html = renderToString(
          <QueryState<string>
            isLoading={false}
            isError
            error={{ status: 503, code: "TEST_ONLY_CODE", message }}
            onRetry={() => {}}
            data={undefined}
          >
            {(d) => <span>fulfilled-{d}</span>}
          </QueryState>,
        );
        expect(html).toContain(message);
        expect(html).toContain("Try again");
        expect(html).not.toContain("animate-pulse");
      }),
      { numRuns: 100 },
    );
  });

  it("fulfilled-empty renders the empty state title", () => {
    fc.assert(
      fc.property(alnum, (title) => {
        const html = renderToString(
          <QueryState<string[]>
            isLoading={false}
            isEmpty
            emptyTitle={title}
            data={[]}
          >
            {() => <span>should-not-render</span>}
          </QueryState>,
        );
        expect(html).toContain(title);
        expect(html).not.toContain("should-not-render");
      }),
      { numRuns: 100 },
    );
  });

  it("fulfilled renders children with the data", () => {
    fc.assert(
      fc.property(alnum, (value) => {
        const html = renderToString(
          <QueryState<string> isLoading={false} data={value}>
            {(d) => <span>value-{d}</span>}
          </QueryState>,
        );
        // React SSR inserts <!-- --> separators between text/expression nodes.
        expect(html.replace(/<!-- -->/g, "")).toContain(`value-${value}`);
        expect(html).not.toContain("animate-pulse");
      }),
      { numRuns: 100 },
    );
  });
});
