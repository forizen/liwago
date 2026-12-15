import { Check, Copy, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { useBusinessMembers, useChangeRole, useCreateInvite, useRemoveMember } from '../../api/businessHooks'
import { buttonClass } from '../../components/ui/button'
import { formatDate } from '../../i18n/format'
import type { BusinessMember, BusinessRole } from '../../types'
import { ErrorText, Panel, RoleChip, Skeleton } from './ui'
import { useBusinessT, useCabinet } from './cabinet'

/** The owner's team: who has access, their role, and one-time invite codes for new staff. */
export function Team() {
  const t = useBusinessT()
  const { business } = useCabinet()
  const members = useBusinessMembers(business.id)

  return (
    <div className="space-y-4">
      <Invite />
      <Panel title={t('team.membersTitle')}>
        {members.isPending ? (
          <Skeleton className="h-24" />
        ) : members.isError ? (
          <ErrorText error={members.error} />
        ) : (
          <ul className="divide-y divide-line">
            {members.data.map((member) => <MemberRow key={member.userId} member={member} />)}
          </ul>
        )}
      </Panel>
    </div>
  )
}

function MemberRow({ member }: { member: BusinessMember }) {
  const t = useBusinessT()
  const { business } = useCabinet()
  const changeRole = useChangeRole(business.id)
  const remove = useRemoveMember(business.id)
  const [confirming, setConfirming] = useState(false)

  return (
    <li className="space-y-2 py-3">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-dune font-display font-bold text-olive dark:text-ink-1">
          {member.name.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <span dir="auto" className="truncate font-semibold">{member.name}</span>
            {member.isMe && <span className="text-xs text-haze">{t('team.you')}</span>}
          </p>
          <p className="text-xs text-haze">{t('team.since', { date: formatDate(member.joinedAt) })}</p>
        </div>
        {member.isMe ? (
          <RoleChip role={member.role} />
        ) : (
          <select
            aria-label={t('team.roleFor', { name: member.name })}
            value={member.role}
            disabled={changeRole.isPending}
            onChange={(event) => changeRole.mutate({ userId: member.userId, role: event.target.value as BusinessRole })}
            className="min-h-11 rounded-md border border-line bg-paper px-2 text-sm font-semibold"
          >
            <option value="cashier">{t('role.cashier')}</option>
            <option value="owner">{t('role.owner')}</option>
          </select>
        )}
      </div>
      {!member.isMe &&
        (confirming ? (
          <div className="flex items-center gap-2 rounded-md bg-danger/5 p-2">
            <p className="flex-1 text-sm">{t('team.removeConfirm', { name: member.name })}</p>
            <button type="button" onClick={() => setConfirming(false)} className={buttonClass.ghost}>{t('cancel')}</button>
            <button type="button" disabled={remove.isPending} onClick={() => remove.mutate(member.userId)} className={`${buttonClass.secondary} text-danger`}>
              {t('team.remove')}
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className="ms-[3.25rem] text-sm font-semibold text-danger underline-offset-4 hover:underline">
            {t('team.remove')}
          </button>
        ))}
      <ErrorText error={changeRole.error ?? remove.error} />
    </li>
  )
}

function Invite() {
  const t = useBusinessT()
  const { business } = useCabinet()
  const [role, setRole] = useState<BusinessRole>('cashier')
  const invite = useCreateInvite(business.id)
  const [copied, setCopied] = useState(false)

  return (
    <Panel title={t('team.inviteTitle')}>
      <p className="mb-3 text-sm text-basalt/80">{t('team.inviteBody')}</p>
      {invite.data ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-md border-2 border-dashed border-dune-deep bg-chalk p-3">
            <code className="flex-1 font-mono text-lg font-semibold tracking-wider break-all select-all">{invite.data.code}</code>
            <button
              type="button"
              aria-label={t('team.copy')}
              onClick={() => {
                void navigator.clipboard?.writeText(invite.data.code).then(() => setCopied(true))
              }}
              className={`${buttonClass.secondary} size-11 shrink-0 px-0`}
            >
              {copied ? <Check aria-hidden="true" className="size-4" strokeWidth={2} /> : <Copy aria-hidden="true" className="size-4" strokeWidth={1.75} />}
            </button>
          </div>
          <p className="text-xs text-haze">
            {t('team.inviteFor', { role: t(`role.${invite.data.role}`), date: formatDate(invite.data.expiresAt) })} {t('team.inviteOnce')}
          </p>
          <p className="rounded-md bg-dune p-3 text-sm">{t('team.inviteHow')}</p>
          <button type="button" onClick={() => { invite.reset(); setCopied(false) }} className={`${buttonClass.ghost} w-full`}>
            {t('team.inviteAnother')}
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div role="radiogroup" aria-label={t('team.inviteRole')} className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-chalk p-1">
            {(['cashier', 'owner'] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={role === value}
                onClick={() => setRole(value)}
                className={`min-h-10 rounded-md text-sm font-semibold ${role === value ? 'bg-paper text-basalt shadow-sm' : 'text-haze'}`}
              >
                {t(`role.${value}`)}
              </button>
            ))}
          </div>
          <p className="text-xs text-haze">{t(`team.roleHint.${role}`)}</p>
          <ErrorText error={invite.error} />
          <button type="button" disabled={invite.isPending} onClick={() => invite.mutate(role)} className={`${buttonClass.dark} w-full`}>
            <UserPlus aria-hidden="true" className="size-4" strokeWidth={1.75} />
            {t('team.createCode')}
          </button>
        </div>
      )}
    </Panel>
  )
}
