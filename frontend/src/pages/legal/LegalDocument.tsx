import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { getDirection } from '../../i18n/languages'
import { LEGAL_NS, legalLanguage } from '../../i18n/legal'
import { useLanguage } from '../../i18n/useLanguage'

export type LegalDoc = 'privacy' | 'terms'

interface Section {
  id: string
  title: string
  text: string
}

type Block = { kind: 'p'; text: string } | { kind: 'ul'; items: string[] }

/**
 * The Privacy Policy or the Terms of Use. Each section's text is plain lines: a line is a paragraph, lines
 * starting with "• " make a list; inside a line **bold**, [label](/path or https://…) and [PLACEHOLDER] work.
 * In a dialog over a check-in the app's own links stay text, so reading never leaves the check-in.
 */
export function LegalDocument({ doc, inDialog = false }: { doc: LegalDoc; inDialog?: boolean }) {
  const { t, i18n } = useTranslation(LEGAL_NS)
  const { lang } = useLanguage()
  // Until a translation exists the texts are English, and are marked so for screen readers and Arabic layout.
  const textLang = legalLanguage(lang)
  const summary = t(`${doc}.summary`, { returnObjects: true }) as string[]
  const sections = t(`${doc}.sections`, { returnObjects: true }) as Section[]
  const meta = [`${doc}.version`, `${doc}.updated`].filter((key) => i18n.exists(key, { ns: LEGAL_NS })).map((key) => t(key))
  const Heading = inDialog ? 'h3' : 'h2'

  return (
    <article lang={textLang} dir={getDirection(textLang)} className="space-y-7 text-[15px] leading-relaxed text-basalt/85">
      <header className="space-y-2">
        {!inDialog && <h1 className="font-display text-2xl font-bold text-basalt">{t(`${doc}.title`)}</h1>}
        <p className="text-sm text-haze"><Inline text={meta.join(' · ')} inDialog={inDialog} /></p>
      </header>

      <p className="rounded-lg border border-line bg-chalk p-4 text-sm">{t('demo')}</p>

      <section aria-labelledby={`${doc}-summary`} className="space-y-2 rounded-lg bg-dune/60 p-4">
        <Heading id={`${doc}-summary`} className="font-display text-base font-semibold text-basalt">{t('summaryTitle')}</Heading>
        <ul className="list-disc space-y-1.5 ps-5 marker:text-olive">
          {summary.map((item) => <li key={item}>{item}</li>)}
        </ul>
      </section>

      {sections.map((section) => (
        <section key={section.id} aria-labelledby={`${doc}-${section.id}`} className="space-y-2">
          <Heading id={`${doc}-${section.id}`} className="font-display text-lg font-semibold text-basalt">{section.title}</Heading>
          {toBlocks(section.text).map((block, index) =>
            block.kind === 'p' ? (
              <p key={index}><Inline text={block.text} inDialog={inDialog} /></p>
            ) : (
              <ul key={index} className="list-disc space-y-1.5 ps-5 marker:text-haze">
                {block.items.map((item) => <li key={item}><Inline text={item} inDialog={inDialog} /></li>)}
              </ul>
            ),
          )}
        </section>
      ))}
    </article>
  )
}

function toBlocks(text: string): Block[] {
  const blocks: Block[] = []
  for (const line of text.split('\n').map((value) => value.trim()).filter(Boolean)) {
    const last = blocks[blocks.length - 1]
    if (!line.startsWith('• ')) blocks.push({ kind: 'p', text: line })
    else if (last?.kind === 'ul') last.items.push(line.slice(2))
    else blocks.push({ kind: 'ul', items: [line.slice(2)] })
  }
  return blocks
}

// **bold** | [label](href) | [PLACEHOLDER] (a detail the team still has to fill in, shown quietly)
const INLINE = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|\[([A-Z][A-Z0-9 ]*[A-Z0-9])\]/g
const linkClass = 'font-semibold text-olive underline underline-offset-2 dark:text-ink-1'

function Inline({ text, inDialog }: { text: string; inDialog: boolean }) {
  const parts: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(INLINE)) {
    const [whole, bold, label, href, placeholder] = match
    const index = match.index ?? 0
    if (index > last) parts.push(text.slice(last, index))
    if (bold !== undefined) parts.push(<strong key={index} className="font-semibold text-basalt">{bold}</strong>)
    else if (label !== undefined && href !== undefined) parts.push(<DocLink key={index} href={href} label={label} inDialog={inDialog} />)
    else if (placeholder !== undefined) parts.push(<mark key={index} className="rounded-sm bg-chalk px-0.5 text-haze">[{placeholder}]</mark>)
    last = index + whole.length
  }
  if (last < text.length) parts.push(text.slice(last))
  return <>{parts}</>
}

function DocLink({ href, label, inDialog }: { href: string; label: string; inDialog: boolean }) {
  if (/^https?:/.test(href)) {
    return <a href={href} target="_blank" rel="noopener noreferrer" className={linkClass}>{label}</a>
  }
  if (href.startsWith('mailto:')) return <a href={href} className={linkClass}>{label}</a>
  // An in-app page would replace the screen under the dialog (and the check-in with it).
  if (inDialog) return <strong className="font-semibold text-basalt">{label}</strong>
  return <Link to={href} className={linkClass}>{label}</Link>
}
