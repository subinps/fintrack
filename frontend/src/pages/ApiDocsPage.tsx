import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Braces } from 'lucide-react';
import { EditorialShell } from '@/components/editorial/EditorialShell';
import { CodeBlock } from '@/components/editorial/CodeBlock';
import { DocSection, DocShell, Endpoint } from '@/components/editorial/DocShell';
import { API_SECTIONS, ERROR_CODES } from '@/lib/docs/api-reference';
import { useMcpToolCatalog } from '@/hooks/useMcp';
import { useRouteCatalog } from '@/hooks/useRouteCatalog';

function documentedEndpoints(): { method: string; path: string }[] {
  return API_SECTIONS.flatMap((section) =>
    (section.endpoints ?? []).map((endpoint) => ({ method: endpoint.method, path: endpoint.path }))
  ).filter((endpoint) => endpoint.path.startsWith('/api'));
}

const key = (endpoint: { method: string; path: string }) => `${endpoint.method} ${endpoint.path}`;

/** The endpoint table, checked against the routes the running server answers. */
function RouteCatalogCheck() {
  const { data, isLoading, isError, refetch } = useRouteCatalog();
  const documented = useMemo(documentedEndpoints, []);

  if (isLoading) {
    return (
      <p className="mb-8 font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">
        Checking this page against the running API…
      </p>
    );
  }

  if (isError || !data) {
    return (
      <div role="status" className="mb-10 rounded-[4px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] px-4 py-3 text-[12.5px] leading-relaxed">
        <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">Live check · GET /api/catalog/routes</p>
        <p className="mt-1.5 text-foreground">
          Could not reach the running API to verify this table.{' '}
          <button type="button" className="font-medium text-primary hover:underline" onClick={() => void refetch()}>
            Try again
          </button>
        </p>
      </div>
    );
  }

  const live = data.routes.filter((route) => route.path.startsWith('/api'));
  const liveKeys = new Set(live.map(key));
  const missing = documented.filter((endpoint) => !liveKeys.has(key(endpoint)));

  return (
    <div
      role="status"
      className="mb-10 rounded-[4px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] px-4 py-3 text-[12.5px] leading-relaxed"
    >
      <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
        Live check · GET /api/catalog/routes
      </p>
      {missing.length === 0 ? (
        <p className="mt-1.5 text-foreground">
          All {documented.length} endpoints on this page answer on the server, which registers {live.length} API routes
          in total.
        </p>
      ) : (
        <div className="mt-1.5 space-y-1 text-foreground">
          <p>
            {documented.length - missing.length} of {documented.length} endpoints on this page answer on the server.
            Documented but not registered: {missing.slice(0, 6).map(key).join(', ')}
            {missing.length > 6 ? ` and ${missing.length - 6} more` : ''}.
          </p>
        </div>
      )}
    </div>
  );
}

function documentedToolNames(): string[] {
  const section = API_SECTIONS.find((item) => item.id === 'mcp-tools');
  return (section?.rows?.body ?? []).flatMap((row) =>
    row[1]
      .split('·')
      .map((name) => name.trim())
      .filter(Boolean)
  );
}

/** The tool table, checked against the list the running server registers. */
function ToolCatalogCheck() {
  const { data, isError, isLoading, refetch } = useMcpToolCatalog();
  const documented = useMemo(documentedToolNames, []);

  if (isLoading) {
    return (
      <p className="mt-3 font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">
        Checking this table against the running server…
      </p>
    );
  }

  if (isError || !data) {
    return (
      <div role="status" className="mt-3 rounded-[4px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] px-4 py-3 text-[12.5px] leading-relaxed">
        <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">Live check · GET /api/catalog/mcp-tools</p>
        <p className="mt-1.5 text-foreground">
          Could not reach the running server to verify this table.{' '}
          <button type="button" className="font-medium text-primary hover:underline" onClick={() => void refetch()}>
            Try again
          </button>
        </p>
      </div>
    );
  }

  const live = new Set(data.tools.map((tool) => tool.name));
  const missing = documented.filter((name) => !live.has(name));
  const undocumented = data.tools.map((tool) => tool.name).filter((name) => !documented.includes(name));

  return (
    <div
      role="status"
      className="mt-3 rounded-[4px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] px-4 py-3 text-[12.5px] leading-relaxed"
    >
      <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
        Live check · GET /api/catalog/mcp-tools
      </p>
      {missing.length === 0 && undocumented.length === 0 ? (
        <p className="mt-1.5 text-foreground">
          All {documented.length} tools in this table are registered by the server: {data.counts.read} read,{' '}
          {data.counts.write} write.
        </p>
      ) : (
        <div className="mt-1.5 space-y-1 text-foreground">
          {missing.length ? <p>Documented but not registered: {missing.join(', ')}.</p> : null}
          {undocumented.length ? <p>Registered but not documented yet: {undocumented.join(', ')}.</p> : null}
        </div>
      )}
    </div>
  );
}

export function ApiDocsPage() {
  const sections = useMemo(
    () => API_SECTIONS.map((section) => ({ id: section.id, label: section.title, group: section.group })),
    []
  );
  const catalog = useMcpToolCatalog();
  const toolCount = catalog.data?.counts.total ?? documentedToolNames().length;

  return (
    <EditorialShell wide>
      <DocShell
        eyebrow="Reference · REST + MCP"
        title={
          <>
            The API, in the <em>order you meet it.</em>
          </>
        }
        lede="Every resource the dashboard and the phone app use, with the payloads they send and the responses they read back. Money is integer paise in a string; a transaction that does not balance is refused."
        meta={
          <>
            <span className="ed-chip">Bearer access token</span>
            <span className="ed-chip">paise as strings</span>
            <span className="ed-chip">page-based pagination</span>
            <span className="ed-chip">{toolCount} MCP tools</span>
          </>
        }
        sections={sections}
      >
        <RouteCatalogCheck />

        {API_SECTIONS.map((section) => (
          <DocSection key={section.id} id={section.id} title={section.title} kicker={section.group}>
            {section.intro ? <p className="ed-prose text-[14.5px]">{section.intro}</p> : null}
            {section.paragraphs?.map((paragraph) => (
              <p key={paragraph.slice(0, 32)} className="ed-prose">
                {paragraph}
              </p>
            ))}

            {section.rows ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse text-left">
                  <thead>
                    <tr className="border-y border-[hsl(var(--ed-ink))]">
                      {section.rows.head.map((cell) => (
                        <th
                          key={cell}
                          scope="col"
                          className="py-2 pr-4 font-mono text-[9.5px] font-normal uppercase tracking-[0.14em] text-muted-foreground"
                        >
                          {cell}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {section.rows.body.map((row) => (
                      <tr key={row[0]} className="border-b border-[hsl(var(--ed-rule))] align-top">
                        <th scope="row" className="py-2.5 pr-4 text-[13px] font-medium text-foreground">
                          {row[0]}
                        </th>
                        <td className="py-2.5 pr-4 text-[12.5px] leading-relaxed text-muted-foreground">
                          {section.id === 'mcp-tools' ? (
                            <span className="font-mono text-[11.5px] leading-relaxed text-foreground">{row[1]}</span>
                          ) : (
                            row[1]
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            {section.id === 'mcp-tools' ? <ToolCatalogCheck /> : null}

            {section.code ? <CodeBlock code={section.code.code} label={section.code.label} dense /> : null}

            {section.note ? (
              <p className="flex gap-2 border-l-2 border-[hsl(var(--ed-accent))] pl-3 text-[12.5px] leading-relaxed text-muted-foreground">
                {section.note}
              </p>
            ) : null}

            {section.endpoints ? (
              <div className="mt-2 rounded-[4px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper))] px-4 py-1">
                {section.endpoints.map((endpoint) => (
                  <Endpoint
                    key={`${endpoint.method} ${endpoint.path}`}
                    method={endpoint.method}
                    path={endpoint.path}
                    auth={endpoint.auth ?? 'Bearer'}
                    note={endpoint.note}
                  >
                    {endpoint.request ? <CodeBlock code={endpoint.request.code} label={endpoint.request.label} dense /> : null}
                    {endpoint.response ? <CodeBlock code={endpoint.response.code} label={endpoint.response.label} dense /> : null}
                  </Endpoint>
                ))}
              </div>
            ) : null}

            {section.id === 'conventions' ? <ErrorTable /> : null}
          </DocSection>
        ))}

        <section className="mt-12 border-t border-[hsl(var(--ed-ink))] pt-8">
          <p className="ed-eyebrow">Next</p>
          <h2 className="ed-h2 mt-3 text-[clamp(1.6rem,1.3rem+1vw,2.1rem)]">The same services, from a script.</h2>
          <p className="ed-prose mt-3">
            finScript runs against the modules these endpoints read, with the same write path. The manual documents the
            language, every module and every attribute, with a sandbox.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              to="/finscript"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[8px] bg-primary-solid px-5 text-[13.5px] font-medium text-white transition-colors hover:bg-primary-solid/90"
            >
              <Braces className="h-4 w-4" aria-hidden="true" /> finScript manual
            </Link>
            <Link
              to="/landing"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] px-5 text-[13.5px] text-foreground transition-colors hover:border-[hsl(var(--ed-ink))]"
            >
              Back to the product guide <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </section>
      </DocShell>
    </EditorialShell>
  );
}

function ErrorTable() {
  return (
    <div className="mt-8">
      <h3 className="ed-h3 text-[17px]">Error codes</h3>
      <p className="ed-prose mt-2 text-[13px]">
        Every error carries a machine code next to the human message. These are the ones a client should branch on.
      </p>
      <div className="mt-4 overflow-x-auto" tabIndex={0} role="region" aria-label="Error codes">
        <table className="w-full min-w-[520px] border-collapse text-left">
          <thead>
            <tr className="border-y border-[hsl(var(--ed-ink))]">
              <th scope="col" className="py-2 pr-4 font-mono text-[9.5px] font-normal uppercase tracking-[0.14em] text-muted-foreground">Code</th>
              <th scope="col" className="py-2 pr-4 font-mono text-[9.5px] font-normal uppercase tracking-[0.14em] text-muted-foreground">Status</th>
              <th scope="col" className="py-2 font-mono text-[9.5px] font-normal uppercase tracking-[0.14em] text-muted-foreground">When</th>
            </tr>
          </thead>
          <tbody>
            {ERROR_CODES.map((row) => (
              <tr key={row.code} className="border-b border-[hsl(var(--ed-rule))] align-top">
                <th scope="row" className="whitespace-nowrap py-2.5 pr-4 font-mono text-[11.5px] font-medium text-foreground">{row.code}</th>
                <td className="ed-num py-2.5 pr-4 text-[12px] text-[hsl(var(--ed-accent))]">{row.status}</td>
                <td className="py-2.5 text-[12.5px] leading-relaxed text-muted-foreground">{row.meaning}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
