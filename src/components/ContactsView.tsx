import { useState, type FormEvent } from 'react';
import {
  Bell,
  BellOff,
  Check,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  findUserByLogin,
  respondContactRequest,
  sendContactRequest,
} from '../services/sosService';
import type {
  AcceptedContactView,
  ContactRequest,
  UsernameEntry,
  UserProfile,
} from '../types';

interface ContactsViewProps {
  me: UserProfile;
  requests: ContactRequest[];
  acceptedContacts: AcceptedContactView[];
  onToggleAlarm: (contact: AcceptedContactView) => Promise<void>;
  onRemoveContact: (pairId: string) => Promise<void>;
  onNotify: (text: string) => void;
}

export function ContactsView({
  me,
  requests,
  acceptedContacts,
  onToggleAlarm,
  onRemoveContact,
  onNotify,
}: ContactsViewProps) {
  const [queryLogin, setQueryLogin] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [foundUser, setFoundUser] = useState<UsernameEntry | null>(null);
  const [sendingReq, setSendingReq] = useState(false);

  const incomingPending = requests.filter(
    (r) => r.status === 'pending' && r.toUid === me.ownerId
  );
  const outgoingPending = requests.filter(
    (r) => r.status === 'pending' && r.fromUid === me.ownerId
  );

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    setSearchError('');
    setFoundUser(null);
    if (!queryLogin.trim()) return;

    setSearching(true);
    try {
      const result = await findUserByLogin(queryLogin);
      if (!result) {
        setSearchError('Пользователь с таким логином не найден.');
      } else if (result.ownerId === me.ownerId) {
        setSearchError('Это ваш собственный логин.');
      } else {
        setFoundUser(result);
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Ошибка поиска.');
    } finally {
      setSearching(false);
    }
  };

  const handleSendRequest = async () => {
    if (!foundUser) return;
    setSendingReq(true);
    setSearchError('');
    try {
      await sendContactRequest(me, foundUser);
      setFoundUser(null);
      setQueryLogin('');
      onNotify(`Заявка отправлена пользователю @${foundUser.login}`);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Не удалось отправить заявку.');
    } finally {
      setSendingReq(false);
    }
  };

  const handleRespond = async (req: ContactRequest, accept: boolean) => {
    try {
      await respondContactRequest(req.id, accept ? 'accepted' : 'declined');
      onNotify(
        accept
          ? `@${req.fromLogin} добавлен в контакты`
          : `Заявка от @${req.fromLogin} отклонена`
      );
    } catch {
      onNotify('Не удалось обновить статус заявки.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink">
          Контакты
        </h1>
        <p className="text-sm text-muted mt-1 leading-relaxed">
          Ваш логин: <span className="font-mono font-semibold text-ink">@{me.login}</span>
          <span className="mx-2" aria-hidden="true">·</span>
          Звонить можно только тем, кто принял заявку
        </p>
      </div>

      {/* Exact @login search */}
      <form
        onSubmit={handleSearch}
        className="bg-surface border border-line rounded-3xl p-5 sm:p-6 space-y-4"
      >
        <div className="text-base font-bold text-ink">Найти по логину</div>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              autoCapitalize="none"
              maxLength={24}
              value={queryLogin}
              onChange={(e) => {
                setQueryLogin(e.target.value.replace(/[^a-zA-Z0-9_@]/g, ''));
                setSearchError('');
              }}
              placeholder="Введите логин (например, anna_sos)"
              className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-canvas border border-line text-sm text-ink font-mono focus:outline-none focus:border-ink"
            />
          </div>
          <button
            type="submit"
            disabled={searching || queryLogin.trim().length < 3}
            className="h-11 px-6 rounded-xl bg-ink text-white text-sm font-semibold hover:bg-ink/90 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {searching ? 'Поиск...' : 'Найти'}
          </button>
        </div>

        {searchError && <p className="text-xs font-semibold text-signal">{searchError}</p>}

        {foundUser && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-canvas rounded-2xl p-4">
            <div>
              <div className="text-base font-bold text-ink">{foundUser.displayName}</div>
              <div className="text-xs font-mono text-muted mt-0.5">@{foundUser.login}</div>
            </div>
            <button
              type="button"
              disabled={sendingReq}
              onClick={handleSendRequest}
              className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl bg-signal text-white text-sm font-semibold hover:bg-signal-dark disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              {sendingReq ? 'Отправка...' : 'Отправить заявку'}
            </button>
          </div>
        )}
      </form>

      {/* Incoming pending requests */}
      {incomingPending.length > 0 && (
        <section className="bg-surface border border-red-200 rounded-3xl overflow-hidden">
          <div className="px-5 py-4 border-b border-line flex items-center justify-between">
            <h2 className="text-base font-bold text-ink">
              Входящие заявки ({incomingPending.length})
            </h2>
          </div>
          <div className="divide-y divide-line">
            {incomingPending.map((req) => (
              <div
                key={req.id}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div>
                  <div className="text-base font-bold text-ink">{req.fromName}</div>
                  <div className="text-xs font-mono text-muted mt-0.5">@{req.fromLogin}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleRespond(req, true)}
                    className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-ink text-white text-sm font-semibold hover:bg-ink/90 transition-colors cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    Принять
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespond(req, false)}
                    className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-canvas text-muted hover:text-signal hover:bg-red-50 text-sm font-semibold transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                    Отклонить
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Outgoing pending requests */}
      {outgoingPending.length > 0 && (
        <section className="bg-surface border border-line rounded-3xl overflow-hidden">
          <div className="px-5 py-4 border-b border-line">
            <h2 className="text-base font-bold text-ink">
              Ожидают ответа ({outgoingPending.length})
            </h2>
          </div>
          <div className="divide-y divide-line">
            {outgoingPending.map((req) => (
              <div key={req.id} className="p-5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-base font-bold text-ink">{req.toName}</div>
                  <div className="text-xs font-mono text-muted mt-0.5">@{req.toLogin}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveContact(req.id)}
                  className="h-10 px-4 rounded-xl bg-canvas text-muted hover:text-signal text-sm font-semibold transition-colors cursor-pointer"
                >
                  Отменить
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Accepted mutual contacts */}
      {acceptedContacts.length === 0 ? (
        <div className="bg-surface border border-line rounded-3xl p-10 text-center">
          <div className="w-12 h-12 rounded-2xl bg-canvas text-muted mx-auto mb-4 flex items-center justify-center">
            <Users className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-ink mb-2">Нет подтверждённых контактов</h2>
          <p className="text-sm text-muted max-w-md mx-auto leading-relaxed">
            Найдите близкого человека по его @логину и отправьте заявку. Как только он нажмёт «Принять», он начнёт получать ваши звонки тревоги и аудио.
          </p>
        </div>
      ) : (
        <section className="bg-surface border border-line rounded-3xl overflow-hidden">
          <div className="px-5 py-4 border-b border-line">
            <h2 className="text-base font-bold text-ink">
              Принятые контакты ({acceptedContacts.length})
            </h2>
          </div>
          <div className="divide-y divide-line">
            {acceptedContacts.map((contact) => (
              <div
                key={contact.pairId}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5"
              >
                <div className="min-w-0">
                  <div className="text-base font-bold text-ink truncate">{contact.peerName}</div>
                  <div className="text-xs font-mono text-muted mt-0.5">@{contact.peerLogin}</div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleAlarm(contact)}
                    className={`inline-flex items-center gap-2 h-10 px-4 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      contact.alarmEnabled
                        ? 'bg-red-50 text-signal hover:bg-red-100'
                        : 'bg-canvas text-muted hover:text-ink'
                    }`}
                  >
                    {contact.alarmEnabled ? (
                      <Bell className="w-4 h-4" />
                    ) : (
                      <BellOff className="w-4 h-4" />
                    )}
                    {contact.alarmEnabled ? 'Звонок вкл.' : 'Без звука'}
                  </button>

                  <button
                    type="button"
                    onClick={() => onRemoveContact(contact.pairId)}
                    aria-label={`Удалить @${contact.peerLogin}`}
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-muted hover:text-signal hover:bg-red-50 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
