'use client';

import { useState, useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Plus, CheckCircle2, Loader2, QrCode } from 'lucide-react';
import { useTranslation } from '../src/utils/i18n';

interface Session {
  id: string;
  connected: boolean;
  hasQR: boolean;
  deletionMode?: 'ME' | 'EVERYONE';
  deleteReceived?: boolean;
  deleteAfterReadMs?: number;
  deleteAfterSentMs?: number;
}

export default function Home() {
  const t = useTranslation();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [activeQR, setActiveQR] = useState<{ id: string; qr: string } | null>(null);
  const [showSetup, setShowSetup] = useState<Session | null>(null);
  const [setupDeleteReceived, setSetupDeleteReceived] = useState(true);
  const [setupReadMin, setSetupReadMin] = useState(5);
  const [setupSentMin, setSetupSentMin] = useState(30);
  const [pendingQR, setPendingQR] = useState<string | null>(null);

  const fetchSessions = async () => {
    try {
      const res = await fetch('/api/sessions');
      const data = await res.json();
      
      setSessions(prevSessions => {
        // Auto-show QR if we are waiting for one and it just became available
        if (pendingQR) {
          const session = data.find((s: Session) => s.id === pendingQR);
          if (session?.hasQR) {
              showQR(pendingQR);
              setPendingQR(null);
          }
        }

        // Check if any previously unconnected session is now connected
        prevSessions.forEach(old => {
            const current = data.find((s: Session) => s.id === old.id);
            if (current && current.connected && !old.connected) {
                setShowSetup(current);
                // Sync setup defaults with the connected session's actual values
                setSetupDeleteReceived(current.deleteReceived ?? true);
                setSetupReadMin(Math.round((current.deleteAfterReadMs || 300000) / 60000));
                setSetupSentMin(Math.round((current.deleteAfterSentMs || 1800000) / 60000));
            }
        });

        // If we are looking at a QR and it's now connected, clear QR
        if (activeQR) {
            const current = data.find((s: Session) => s.id === activeQR.id);
            if (current?.connected) {
                setActiveQR(null);
            }
        }

        // Merge local changes (like deletionMode) if showing setup
        return data.map((serverSession: Session) => {
           const localSession = prevSessions.find(s => s.id === serverSession.id);
           if (showSetup && localSession && serverSession.id === showSetup.id) {
               return { ...serverSession, deletionMode: localSession.deletionMode || serverSession.deletionMode };
           }
           return serverSession;
        });
      });
    } catch (err) {
      console.error('Failed to fetch sessions', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSessions();
    const interval = setInterval(fetchSessions, pendingQR ? 1000 : 3000);
    return () => clearInterval(interval);
  }, [activeQR, pendingQR]);

  const createSession = async () => {
    setCreating(true);
    const sid = 'session-' + Date.now();
    try {
      await fetch(`/api/sessions/${sid}`, { method: 'POST' });
      setPendingQR(sid);
      fetchSessions();
    } catch (err) {
      alert('Failed to create session');
    } finally {
      setCreating(false);
    }
  };

  const showQR = async (id: string) => {
    try {
      const res = await fetch(`/api/sessions/${id}/qr`);
      const data = await res.json();
      if (data.qr) {
        setActiveQR({ id, qr: data.qr });
      }
    } catch (err) {
      console.error('QR not found yet');
    }
  };

  const updateDeletionMode = async (id: string, mode: string) => {
    try {
      await fetch(`/api/sessions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
            deletionMode: mode,
            deleteReceived: setupDeleteReceived,
            deleteAfterReadMs: setupReadMin * 60 * 1000,
            deleteAfterSentMs: setupSentMin * 60 * 1000
        })
      });
      setShowSetup(null);
      fetchSessions();
    } catch (err) {
      alert('Failed to update preferences');
    }
  };

  return (
    <main className="min-h-screen p-8 max-w-6xl mx-auto">
      <div className="flex items-center gap-3 mb-12">
        <div className="bg-green-600 p-2 rounded-xl">
          <QrCode className="text-white" size={32} />
        </div>
        <h1 className="text-3xl font-bold tracking-tight">{t.title}</h1>
      </div>

      <div className="flex flex-col md:flex-row gap-12 items-start">
        {/* Left Column: Create & QR (Sidebar style) */}
        <div className="w-full md:w-[380px] shrink-0 space-y-8 sticky top-8">
          <div className="bg-white border border-gray-100 rounded-3xl p-8 shadow-sm">
            <h2 className="text-xl font-bold mb-4">{t.connectDevice}</h2>
            <p className="text-gray-500 text-sm mb-6">
              {t.noSessionsDesc}
            </p>
            
            <button
              onClick={createSession}
              disabled={creating}
              className="w-full bg-green-600 hover:bg-green-700 text-white px-6 py-4 rounded-2xl flex items-center justify-center gap-3 font-bold transition-all transform active:scale-95 disabled:opacity-50 shadow-lg shadow-green-100"
            >
              {creating ? <Loader2 className="animate-spin" size={24} /> : <Plus size={24} />}
              {t.connectButton}
            </button>

            {creating || pendingQR ? (
                <div className="mt-10 pt-10 border-t border-gray-100 flex flex-col items-center animate-pulse">
                    <Loader2 className="animate-spin text-green-600 mb-4" size={48} />
                    <p className="text-sm font-bold text-gray-700">{t.initializing}</p>
                    <p className="text-xs text-gray-400 mt-1">{t.generatingQR}</p>
                </div>
            ) : activeQR ? (
              <div className="mt-10 pt-10 border-t border-gray-100 animate-in fade-in slide-in-from-top-4 duration-500">
                <div className="text-center">
                  <h3 className="text-lg font-bold mb-2">{t.linkHeading} {activeQR.id}</h3>
                  <p className="text-sm text-gray-500 mb-6">{t.scanInstructions}</p>
                  
                  <div className="bg-white p-4 border-4 border-green-50 rounded-3xl inline-block mb-6 shadow-inner">
                    <QRCodeSVG value={activeQR.qr} size={220} />
                  </div>

                  <button
                    onClick={() => setActiveQR(null)}
                    className="w-full py-3 text-gray-400 font-semibold hover:text-gray-600 hover:bg-gray-50 rounded-xl transition-colors text-sm"
                  >
                    {t.cancelHide}
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="bg-orange-50 border border-orange-100 rounded-3xl p-6">
            <h4 className="font-bold text-orange-900 mb-3 flex items-center gap-2">
              <span className="text-xl">⚡</span>
              {t.howToClear}
            </h4>
            <div className="space-y-4 text-sm text-orange-800 leading-relaxed">
              <div>
                <p className="font-bold mb-1">{t.startClearing}</p>
                <p className="opacity-80">{t.startDesc}</p>
              </div>
              <div>
                <p className="font-bold mb-1">{t.immediateClear}</p>
                <p className="opacity-80">{t.immediateDesc}</p>
              </div>
              <div>
                <p className="font-bold mb-1">{t.stopCleanup}</p>
                <p className="opacity-80">{t.stopDesc}</p>
              </div>
              <div>
                <p className="font-bold mb-1">{t.settingsTrigger}</p>
                <p className="opacity-80">{t.settingsDesc}</p>
              </div>
            </div>
          </div>

          <div className="bg-red-50 border border-red-100 rounded-3xl p-6">
            <h4 className="font-bold text-red-900 mb-2 flex items-center gap-2">
              <span className="text-xl">⚠️</span>
              {t.warning}
            </h4>
            <p className="text-sm text-red-800 leading-relaxed opacity-90">
              {t.warningDesc}
            </p>
          </div>

          <div className="bg-blue-50 border border-blue-100 rounded-3xl p-6">
            <h4 className="font-bold text-blue-900 mb-2 flex items-center gap-2">
              <CheckCircle2 size={18} />
              {t.tips}
            </h4>
            <ul className="text-sm text-blue-800 space-y-2 opacity-80 leading-relaxed">
              <li>{t.tips1}</li>
              <li>{t.tips2}</li>
              <li>{t.tips3}</li>
            </ul>
          </div>
        </div>

        {/* Right Column: Sessions List (Main content) */}
        <div className="flex-1 space-y-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold">{t.activeSessions}</h2>
            <span className="bg-white border border-gray-200 text-gray-600 px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider shadow-sm">
              {sessions.length} {t.connected}
            </span>
          </div>

          <div className="grid gap-4">
            {loading && sessions.length === 0 ? (
              <div className="flex justify-center p-24">
                <Loader2 className="animate-spin text-green-600" size={48} />
              </div>
            ) : sessions.length === 0 ? (
              <div className="bg-white border-2 border-dashed border-gray-100 rounded-3xl p-20 text-center">
                <div className="bg-gray-50 w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4 text-gray-300">
                  <QrCode size={32} />
                </div>
                <h3 className="font-bold text-gray-900 mb-1">{t.noSessions}</h3>
                <p className="text-gray-500 text-sm">{t.noSessionsDesc}</p>
              </div>
            ) : (
              sessions.map((session) => (
                <div
                  key={session.id}
                  className="bg-white border border-gray-100 rounded-2xl p-5 flex items-center justify-between shadow-sm hover:shadow-md transition-shadow group"
                >
                  <div className="flex items-center gap-5">
                    <div className="relative">
                      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${session.connected ? 'bg-green-100 text-green-600' : 'bg-orange-100 text-orange-600'}`}>
                        <QrCode size={24} />
                      </div>
                      <div className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-white ${session.connected ? 'bg-green-500' : 'bg-orange-400'}`} />
                    </div>
                    <div>
                      <h3 className="font-bold text-gray-900">{session.id}</h3>
                      <div className="flex items-center gap-2">
                        <p className="text-sm text-gray-500">
                          {session.connected ? t.connected : (session.hasQR ? t.waitingScan : t.initializing)}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {session.hasQR && !session.connected && (
                      <button
                        onClick={() => showQR(session.id)}
                        className={`px-4 py-2 rounded-xl text-sm font-bold transition-all ${activeQR?.id === session.id ? 'bg-green-600 text-white' : 'bg-blue-50 text-blue-600 hover:bg-blue-100'}`}
                      >
                        {activeQR?.id === session.id ? 'Viewing QR' : 'Show QR'}
                      </button>
                    )}
                    {session.connected && (
                      <div className="flex items-center gap-2 text-green-600 bg-green-50 px-3 py-1.5 rounded-xl text-sm font-bold">
                        <CheckCircle2 size={18} />
                        {t.activeBadge}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {showSetup && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-[60]">
          <div className="bg-white p-8 rounded-2xl shadow-2xl max-w-md w-full overflow-y-auto max-h-[90vh]">
            <h2 className="text-2xl font-bold mb-2">{t.setupTitle}</h2>
            <p className="text-gray-600 mb-6">{t.setupDesc} <strong>{showSetup.id}</strong>.</p>
            
            <div className="grid gap-3 mb-6">
              <button
                onClick={() => setSessions(prev => prev.map(s => s.id === showSetup.id ? {...s, deletionMode: 'EVERYONE'} : s))}
                className={`text-left p-4 border-2 rounded-xl transition-all group ${(sessions.find(s => s.id === showSetup.id)?.deletionMode || 'EVERYONE') === 'EVERYONE' ? 'border-green-500 bg-green-50' : 'border-gray-100 hover:border-green-500'}`}
              >
                <div className="font-bold text-lg group-hover:text-green-600">{t.deleteEveryone}</div>
                <div className="text-sm text-gray-500">{t.deleteEveryoneDesc}</div>
              </button>
              
              <button
                onClick={() => setSessions(prev => prev.map(s => s.id === showSetup.id ? {...s, deletionMode: 'ME'} : s))}
                className={`text-left p-4 border-2 rounded-xl transition-all group ${sessions.find(s => s.id === showSetup.id)?.deletionMode === 'ME' ? 'border-blue-500 bg-blue-50' : 'border-gray-100 hover:border-blue-500'}`}
              >
                <div className="font-bold text-lg group-hover:text-blue-600">{t.deleteMe}</div>
                <div className="text-sm text-gray-500">{t.deleteMeDesc}</div>
              </button>
            </div>

            <div className="space-y-4">
                <div className="flex items-center gap-3 p-4 bg-gray-50 rounded-xl">
                <input
                    type="checkbox"
                    id="deleteReceived"
                    checked={setupDeleteReceived}
                    onChange={(e) => setSetupDeleteReceived(e.target.checked)}
                    className="w-5 h-5 accent-green-600 cursor-pointer"
                />
                <label htmlFor="deleteReceived" className="text-sm font-semibold cursor-pointer">
                    {t.deleteOthers}
                </label>
                </div>

                <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                        <label className="text-[10px] uppercase font-bold text-gray-400 px-1">{t.readTiming}</label>
                        <input 
                            type="number" 
                            value={setupReadMin}
                            onChange={(e) => setSetupReadMin(parseInt(e.target.value) || 1)}
                            className="w-full p-3 border-2 border-gray-100 rounded-xl text-sm focus:border-green-500 outline-none"
                        />
                    </div>
                    <div className="space-y-1">
                        <label className="text-[10px] uppercase font-bold text-gray-400 px-1">{t.sentTiming}</label>
                        <input 
                            type="number" 
                            value={setupSentMin}
                            onChange={(e) => setSetupSentMin(parseInt(e.target.value) || 1)}
                            className="w-full p-3 border-2 border-gray-100 rounded-xl text-sm focus:border-green-500 outline-none"
                        />
                    </div>
                </div>

                <button
                    onClick={() => updateDeletionMode(showSetup.id, sessions.find(s => s.id === showSetup.id)?.deletionMode || 'EVERYONE')}
                    className="w-full bg-green-600 hover:bg-green-700 text-white py-4 rounded-xl font-bold transition-all shadow-lg shadow-green-100"
                >
                    {t.saveSettings}
                </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}