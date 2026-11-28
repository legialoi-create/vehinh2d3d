import React, { useState, useEffect } from 'react';
import { GeometryCanvas3D } from './components/GeometryCanvas3D';
import { GeometryDetailsPanel } from './components/GeometryDetailsPanel';
import { AiLogPanel, AiLogEntry } from './components/AiLogPanel';
import { ApiKeyModal } from './components/ApiKeyModal';
import { PRESET_SAMPLES } from './data/presets';
import { GeometryData, Vertex } from './types';
import { tryGenerateFallbackGeometry, enrichGeometryWithCircles } from './utils/fallbackGeometry';
import {
  Sparkles,
  Key,
  AlertTriangle,
  Send,
  Box,
  Lightbulb,
} from 'lucide-react';

export default function App() {
  const [prompt, setPrompt] = useState<string>('');
  const [geometry, setGeometry] = useState<GeometryData>(PRESET_SAMPLES[0].data);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState<boolean>(false);
  const [selectedVertex, setSelectedVertex] = useState<Vertex | null>(null);

  // AI Logs state
  const [logs, setLogs] = useState<AiLogEntry[]>([
    {
      id: '1',
      timestamp: new Date().toLocaleTimeString('vi-VN', { hour12: false }),
      type: 'info',
      message: 'Hệ thống AI đã khởi tạo sẵn sàng. Đang hiển thị mẫu mặc định: ' + PRESET_SAMPLES[0].title,
    },
  ]);

  // Custom API key stored in localStorage
  const [customApiKey, setCustomApiKey] = useState<string>(() => {
    return localStorage.getItem('GEMINI_API_KEY') || '';
  });
  const [isKeyModalOpen, setIsKeyModalOpen] = useState<boolean>(false);

  const addLog = (type: 'info' | 'success' | 'warning' | 'error', message: string) => {
    const timeStr = new Date().toLocaleTimeString('vi-VN', { hour12: false });
    setLogs(prev => [...prev, { id: Date.now().toString() + Math.random(), timestamp: timeStr, type, message }]);
  };

  const saveApiKey = (key: string) => {
    setCustomApiKey(key);
    if (key) {
      localStorage.setItem('GEMINI_API_KEY', key);
      addLog('success', 'Đã lưu Gemini API Key cá nhân mới.');
    } else {
      localStorage.removeItem('GEMINI_API_KEY');
      addLog('info', 'Đã xóa Gemini API Key cá nhân.');
    }
  };

  const handleGenerate = async (queryPrompt?: string) => {
    const textToSubmit = queryPrompt || prompt;
    if (!textToSubmit.trim()) return;

    setLoading(true);
    setError(null);
    setQuotaExceeded(false);

    addLog('info', `Gửi request tới Server backend Express: "${textToSubmit.slice(0, 50)}..."`);

    try {
      const response = await fetch('/api/generate-geometry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: textToSubmit,
          customApiKey: customApiKey || undefined,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        if (response.status === 429 || data.quotaExceeded) {
          setQuotaExceeded(true);
          const errMsg = data.error || 'Đã hết lượt gọi Gemini API miễn phí (429 RESOURCE_EXHAUSTED).';
          addLog('error', `LỖI 429: ${errMsg}`);

          // Try smart fallback geometry generator
          const fallback = tryGenerateFallbackGeometry(textToSubmit);
          if (fallback) {
            const enriched = enrichGeometryWithCircles(fallback, textToSubmit);
            setGeometry(enriched);
            setSelectedVertex(null);
            addLog(
              'warning',
              `Đã tự động dựng hình 3D tương ứng bằng Chế độ Phân tích Tự động (Offline Fallback): ${enriched.title}`
            );
            return;
          }

          throw new Error(errMsg);
        }
        const errMsg = data.error || 'Lỗi 500 từ server backend.';
        addLog('error', `LỖI SERVER: ${errMsg}`);
        throw new Error(errMsg);
      }

      // Parse JSON from result
      let parsedData: GeometryData;
      if (typeof data.result === 'string') {
        parsedData = JSON.parse(data.result);
      } else {
        parsedData = data.result;
      }

      if (!parsedData.vertices || !Array.isArray(parsedData.vertices)) {
        addLog('error', 'Lỗi dữ liệu: AI trả về JSON không chứa danh sách đỉnh hợp lệ.');
        throw new Error('Dữ liệu JSON từ AI không chứa danh sách đỉnh hợp lệ.');
      }

      // Enrich with circles if missing
      parsedData = enrichGeometryWithCircles(parsedData, textToSubmit);

      setGeometry(parsedData);
      setSelectedVertex(null);
      addLog(
        'success',
        `Thành công! Đã tạo xong hình 3D "${parsedData.title}" (${parsedData.vertices.length} đỉnh, ${parsedData.edges.length} cạnh).`
      );
    } catch (err: any) {
      console.error('Error generating geometry:', err);
      setError(err.message || 'Lỗi không xác định.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectPreset = (presetId: string) => {
    const found = PRESET_SAMPLES.find(p => p.id === presetId);
    if (found) {
      const enriched = enrichGeometryWithCircles(found.data, found.prompt);
      setGeometry(enriched);
      setPrompt(found.prompt);
      setError(null);
      setQuotaExceeded(false);
      setSelectedVertex(null);
      addLog('info', `Đã tải mẫu dựng sẵn: ${found.title}`);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-sky-500 selection:text-slate-950">
      {/* Top Application Header */}
      <header className="border-b border-slate-800/80 bg-slate-900/60 backdrop-blur-md sticky top-0 z-30 px-4 lg:px-8 py-3.5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-gradient-to-tr from-sky-500 to-indigo-600 text-slate-950 font-bold shadow-lg shadow-sky-500/20">
            <Box className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-base font-extrabold text-white tracking-tight flex items-center gap-2">
              Vẽ Hình Học AI 3D
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-400 border border-sky-500/20 font-mono font-medium">
                Gemini AI
              </span>
            </h1>
            <p className="text-xs text-slate-400 hidden sm:block">
              Vẽ hình 2D/3D toán học tự động từ đề bài tiếng Việt bằng AI & Three.js
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsKeyModalOpen(true)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition shadow-sm ${
              customApiKey
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700 hover:text-white'
            }`}
          >
            <Key className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">API Key:</span>
            <span>{customApiKey ? 'Đã thiết lập' : 'Cấu hình Key'}</span>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 lg:p-6 flex flex-col gap-5">
        {/* Prompt Input Section */}
        <section className="bg-slate-900 border border-slate-800/90 rounded-2xl p-4 lg:p-5 shadow-xl space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <label htmlFor="geometry-prompt" className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-sky-400" /> Nhập đề bài hoặc mô tả hình học
            </label>
            <span className="hidden sm:inline text-slate-500">Ví dụ: Hình chóp S.ABCD đáy hình vuông, SA ⊥ đáy</span>
          </div>

          <div className="relative flex items-center">
            <textarea
              id="geometry-prompt"
              rows={2}
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              placeholder="Nhập bài toán... (Ví dụ: Cho hình chóp S.ABCD có đáy ABCD là hình vuông cạnh a, SA vuông góc mặt phẳng đáy, góc giữa SB và đáy bằng 60 độ...)"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-sky-100 placeholder-slate-500 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 resize-none font-sans"
            />
            <button
              onClick={() => handleGenerate()}
              disabled={loading || !prompt.trim()}
              className="absolute right-3 bottom-3 px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 disabled:opacity-50 text-slate-950 font-bold text-xs flex items-center gap-2 shadow-lg shadow-sky-500/20 transition cursor-pointer disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                  Đang tính toán 3D...
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" /> Vẽ Hình AI
                </>
              )}
            </button>
          </div>

          {/* Quick Preset Sample Chips */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-1 text-xs no-scrollbar">
            <span className="text-slate-500 font-medium shrink-0 flex items-center gap-1">
              <Lightbulb className="w-3.5 h-3.5 text-amber-400" /> Mẫu có sẵn:
            </span>
            {PRESET_SAMPLES.map(preset => (
              <button
                key={preset.id}
                onClick={() => handleSelectPreset(preset.id)}
                className="shrink-0 px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-sky-300 font-medium transition flex items-center gap-1.5"
              >
                <span>{preset.title}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Quota Exceeded Alert Banner */}
        {quotaExceeded && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 text-amber-200 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-lg">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className="font-bold text-amber-300 text-sm">Đã đạt giới hạn lượt gọi Gemini API (Quota Exceeded 429)</p>
                <p className="text-amber-200/80">
                  Hệ thống AI miễn phí hiện đang đạt giới hạn tần suất. Bạn có thể chọn mẫu hình vẽ sẵn ở trên hoặc nhập Gemini API Key cá nhân của bạn để vẽ hình liên tục.
                </p>
              </div>
            </div>
            <button
              onClick={() => setIsKeyModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shrink-0 transition shadow-md"
            >
              Cấu hình API Key Cá Nhân
            </button>
          </div>
        )}

        {/* General Error Banner */}
        {error && !quotaExceeded && (
          <div className="bg-rose-500/10 border border-rose-500/30 rounded-2xl p-4 text-rose-200 text-xs flex items-center gap-3 shadow-lg">
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
            <p className="font-medium">{error}</p>
          </div>
        )}

        {/* 3D Visualizer & Inspector Grid Layout */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-5 flex-1 min-h-[500px]">
          {/* Interactive 3D Canvas (Spans 2 cols on lg screens) */}
          <div className="lg:col-span-2 min-h-[480px]">
            <GeometryCanvas3D
              geometry={geometry}
              selectedVertexId={selectedVertex?.id}
              onSelectVertex={setSelectedVertex}
            />
          </div>

          {/* Right Column: Geometry Details Box stacked directly ABOVE AI Processing Log & Error Box */}
          <div className="lg:col-span-1 flex flex-col gap-4">
            {/* Ô 1: Thông tin hình vẽ (Title, Đỉnh, Cạnh, Tọa độ) */}
            <GeometryDetailsPanel
              geometry={geometry}
              selectedVertex={selectedVertex}
              onSelectVertex={setSelectedVertex}
            />

            {/* Ô 2: Ô Nhật ký xử lý AI & Lỗi (Nằm ngay bên dưới Ô Thông tin) */}
            <AiLogPanel
              logs={logs}
              loading={loading}
              quotaExceeded={quotaExceeded}
              onOpenKeyModal={() => setIsKeyModalOpen(true)}
              onClearLogs={() => setLogs([])}
            />
          </div>
        </section>
      </main>

      {/* Api Key Modal */}
      <ApiKeyModal
        isOpen={isKeyModalOpen}
        onClose={() => setIsKeyModalOpen(false)}
        apiKey={customApiKey}
        onSaveApiKey={saveApiKey}
      />
    </div>
  );
}
