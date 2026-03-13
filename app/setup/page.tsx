'use client';

import { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Loader2, CheckCircle2, ShieldAlert } from 'lucide-react';
import { useTranslation } from '../../src/utils/i18n';

function SetupContent() {
  const t = useTranslation();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<any>(null);
  const [deletionMode, setDeletionMode] = useState('EVERYONE');
  const [deleteReceived, setDeleteReceived] = useState(true);
  const [readMin, setReadMin] = useState(5);
  const [sentMin, setSentMin] = useState(30);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!token) {
      setError('Missing token');
      setLoading(false);
      return;
    }

    fetch(`/api/setup/verify?token=${token}`)
      .then(res => res.json())
      .then(data => {
        if (data.error) {
          setError(data.error);
        } else {
          setSession(data);
          setDeletionMode(data.deletionMode);
          setDeleteReceived(data.deleteReceived);
          setReadMin(Math.round((data.deleteAfterReadMs || 300000) / 60000));
          setSentMin(Math.round((data.deleteAfterSentMs || 1800000) / 60000));
        }
      })
      .catch(err => setError('Connection failed'))
      .finally(() => {
        setLoading(false);
      });
  }, [token]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/setup/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          deletionMode,
          deleteReceived,
          deleteAfterReadMs: readMin * 60 * 1000,
          deleteAfterSentMs: sentMin * 60 * 1000
        })
      });
      const data = await res.json();
      if (data.error) {
        alert(data.error);
      } else {
        setDone(true);
      }
    } catch (err) {
      alert('Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Loader2 className="animate-spin text-green-600" size={48} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
        <div className="bg-white p-8 rounded-3xl shadow-xl max-w-sm w-full text-center border border-red-100">
          <ShieldAlert className="text-red-500 mx-auto mb-4" size={64} />
          <h1 className="text-2xl font-bold mb-2">{t.linkExpired}</h1>
          <p className="text-gray-500 mb-6">{t.linkExpiredDesc}</p>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
        <div className="bg-white p-8 rounded-3xl shadow-xl max-w-sm w-full text-center border border-green-100">
          <CheckCircle2 className="text-green-500 mx-auto mb-4" size={64} />
          <h1 className="text-2xl font-bold mb-2">{t.settingsUpdated}</h1>
          <p className="text-gray-500 mb-6">{t.settingsUpdatedDesc}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 py-12 px-4">
      <div className="max-w-md mx-auto">
        <div className="bg-white p-8 rounded-3xl shadow-xl border border-gray-100">
          <div className="flex items-center gap-3 mb-8">
            <div className="bg-green-600 p-2 rounded-xl text-white">
              <CheckCircle2 size={24} />
            </div>
            <div>
              <h1 className="text-xl font-bold">{t.editingSession}</h1>
              <p className="text-xs text-gray-400">{session.sessionId}</p>
            </div>
          </div>

          <div className="space-y-6">
            <div className="grid gap-3">
              <label className="text-sm font-bold text-gray-700">{t.deletionMode}</label>
              <button
                onClick={() => setDeletionMode('EVERYONE')}
                className={`text-left p-4 border-2 rounded-2xl transition-all ${deletionMode === 'EVERYONE' ? 'border-green-50 bg-green-50 text-green-700 ring-2 ring-green-500' : 'border-gray-100'}`}
              >
                <div className="font-bold">{t.deleteEveryone}</div>
                <div className="text-xs text-gray-500">{t.deleteEveryoneDesc}</div>
              </button>
              <button
                onClick={() => setDeletionMode('ME')}
                className={`text-left p-4 border-2 rounded-2xl transition-all ${deletionMode === 'ME' ? 'border-blue-50 bg-blue-50 text-blue-700 ring-2 ring-blue-500' : 'border-gray-100'}`}
              >
                <div className="font-bold">{t.deleteMe}</div>
                <div className="text-xs text-gray-500">{t.deleteMeDesc}</div>
              </button>
            </div>

            <div className="space-y-4">
                <div className="flex items-center gap-3 p-4 bg-gray-50 rounded-2xl">
                    <input
                        type="checkbox"
                        id="deleteReceived"
                        checked={deleteReceived}
                        onChange={(e) => setDeleteReceived(e.target.checked)}
                        className="w-5 h-5 accent-green-600 cursor-pointer"
                    />
                    <label htmlFor="deleteReceived" className="text-sm font-bold cursor-pointer">
                        {t.deleteOthers}
                    </label>
                </div>

                <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                        <label className="text-[10px] uppercase font-bold text-gray-400 px-1">{t.readTiming}</label>
                        <input 
                            type="number" 
                            value={readMin}
                            onChange={(e) => setReadMin(parseInt(e.target.value) || 1)}
                            className="w-full p-3 border-2 border-gray-100 rounded-xl text-sm focus:border-green-500 outline-none"
                        />
                    </div>
                    <div className="space-y-1">
                        <label className="text-[10px] uppercase font-bold text-gray-400 px-1">{t.sentTiming}</label>
                        <input 
                            type="number" 
                            value={sentMin}
                            onChange={(e) => setSentMin(parseInt(e.target.value) || 1)}
                            className="w-full p-3 border-2 border-gray-100 rounded-xl text-sm focus:border-green-500 outline-none"
                        />
                    </div>
                </div>

                <button
                    onClick={handleSave}
                    disabled={saving}
                    className="w-full bg-green-600 hover:bg-green-700 text-white py-4 rounded-2xl font-bold shadow-lg shadow-green-100 flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-50"
                >
                    {saving && <Loader2 className="animate-spin" size={20} />}
                    {t.saveSettings}
                </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SetupPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-gray-50"><Loader2 className="animate-spin text-green-600" size={48} /></div>}>
      <SetupContent />
    </Suspense>
  );
}