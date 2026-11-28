import React from 'react';
import { Terminal, CheckCircle2, AlertTriangle, AlertCircle, RefreshCw } from 'lucide-react';

export interface AiLogEntry {
  id: string;
  timestamp: string;
  type: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

interface AiLogPanelProps {
  logs: AiLogEntry[];
  loading: boolean;
  activeModel?: string;
  quotaExceeded?: boolean;
  onOpenKeyModal?: () => void;
  onClearLogs?: () => void;
}

export const AiLogPanel: React.FC<AiLogPanelProps> = ({
  logs,
  loading,
  activeModel = 'gemini-3.6-flash',
  quotaExceeded,
  onOpenKeyModal,
  onClearLogs,
}) => {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-xl flex flex-col text-slate-100">
      {/* Header */}
      <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-sky-400" />
          <h4 className="text-xs font-bold text-white uppercase tracking-wider">
            Nhật ký xử lý AI & Lỗi
          </h4>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] px-2 py-0.5 rounded bg-slate-950 text-slate-400 font-mono border border-slate-800">
            {activeModel}
          </span>
          {onClearLogs && (
            <button
              onClick={onClearLogs}
              className="text-[10px] text-slate-500 hover:text-slate-300 font-medium transition"
            >
              Xóa log
            </button>
          )}
        </div>
      </div>

      {/* Log Entries Container */}
      <div className="bg-slate-950 rounded-xl border border-slate-800/90 p-3 h-40 overflow-y-auto font-mono text-[11px] leading-relaxed space-y-1.5 scrollbar-thin">
        {logs.length === 0 ? (
          <p className="text-slate-600 italic">Sẵn sàng. Nhập đề bài để xem tiến trình xử lý AI...</p>
        ) : (
          logs.map(log => (
            <div key={log.id} className="flex items-start gap-1.5">
              <span className="text-slate-500 shrink-0 select-none">[{log.timestamp}]</span>
              <div className="flex-1 break-words">
                {log.type === 'info' && <span className="text-sky-300">{log.message}</span>}
                {log.type === 'success' && (
                  <span className="text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 shrink-0 inline" /> {log.message}
                  </span>
                )}
                {log.type === 'warning' && (
                  <span className="text-amber-300 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 shrink-0 inline" /> {log.message}
                  </span>
                )}
                {log.type === 'error' && (
                  <span className="text-rose-400 font-semibold flex items-start gap-1">
                    <AlertCircle className="w-3 h-3 shrink-0 inline mt-0.5" /> {log.message}
                  </span>
                )}
              </div>
            </div>
          ))
        )}

        {loading && (
          <div className="flex items-center gap-2 text-sky-400 pt-1 animate-pulse">
            <RefreshCw className="w-3 h-3 animate-spin" />
            <span>Đang gửi request & nhận phản hồi từ Gemini API...</span>
          </div>
        )}
      </div>

      {/* Quick Action Footer if Quota Error */}
      {quotaExceeded && (
        <div className="mt-2.5 pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs">
          <span className="text-amber-400 font-medium text-[11px] flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5" /> Lỗi 429: Đạt giới hạn lượt gọi
          </span>
          {onOpenKeyModal && (
            <button
              onClick={onOpenKeyModal}
              className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-semibold border border-amber-500/30 text-[11px] transition"
            >
              Cấu hình API Key
            </button>
          )}
        </div>
      )}
    </div>
  );
};
