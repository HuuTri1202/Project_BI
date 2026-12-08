import {
  MEASURE_AGG_HINTS,
  MEASURE_AGG_LABELS,
  moTaThuocDo,
  type ExplorerFieldDto,
  type ExplorerQueryDto,
  type ExplorerSqlDto,
  type MeasureAgg,
  type MeasureFormat,
} from '@bi/shared';
import { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';

import type { NgoaiCanhMoHinh } from '../DataModelPage';

import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { TBody, Td, Th, THead, TableWrap, Tr } from '../../../components/ui/Table';
import { EmptyState, ErrorState, TableSkeleton } from '../../../components/ui/states';
import { CubeOfflineNotice } from '../../../features/datamodels/CubeOfflineNotice';
import { groupBySheet, shortName, type LoaiTruong } from '../../../features/datamodels/sheets';
import { TypeGlyph } from '../../../features/datamodels/TypeGlyph';
import {
  useExplorerFields,
  useExplorerStatus,
  useQuerySql,
  useRunQuery,
} from '../../../features/datamodels/hooks';
import { getApiError } from '../../../services/apiClient';

/**
 * Tab Explorer — §10.7.
 *
 * Đây là tab DUY NHẤT của §10 phụ thuộc Cube.js. Ba tab kia chỉ đọc MySQL và
 * ClickHouse, nên chúng vẫn chạy bình thường khi Cube tắt — và màn hình báo lỗi
 * ở dưới NÓI RA điều đó, vì "cái gì vẫn dùng được" đáng giá đúng bằng "lệnh nào
 * phải chạy".
 *
 * Trình duyệt không bao giờ thấy một tên cube: nó gửi ID, Express tra trong
 * phạm vi mô hình đã lọc theo tổ chức rồi tự dựng tên. Xem
 * `services/datamodel/explorer.ts`.
 */

/**
 * Định dạng một ô kết quả.
 *
 * ─── Vì sao phải theo VAI TRÒ CỘT, không theo kiểu của giá trị ──────────────
 *
 * Bản đầu hỏi `typeof cell === 'number'`. Sai cả hai chiều:
 *
 *   - ClickHouse trả số qua JSON dưới dạng **chuỗi**, và Cube chuyển thẳng.
 *     Nên `typeof` ra `'string'`, nhánh định dạng không chạy, và người dùng nhận
 *     `301031712.6019382` — vừa không có dấu phân cách, vừa lộ nguyên rác dấu
 *     phẩy động của phép cộng Float64.
 *   - Ngược lại, một CHIỀU mang giá trị số (mã bưu chính, mã sản phẩm) lại bị
 *     chèn dấu phân cách hàng nghìn, biến `10024` thành `10.024` — một mã định
 *     danh bị bẻ thành một con số.
 *
 * `kind` biết chắc điều mà `typeof` chỉ đoán: thước đo là để đọc như số, chiều
 * là để đọc như nhãn.
 *
 * Hai chữ số thập phân là lựa chọn HIỂN THỊ, không phải làm tròn dữ liệu: nó
 * vừa đủ cho tiền, và nó là thứ cắt đuôi `…6019382` vốn chỉ là sai số dấu phẩy
 * động chứ không mang thông tin nào.
 */
/**
 * Mốc thời gian Cube trả về, dạng ISO không múi giờ.
 *
 * Cube trả `2026-10-26T00:00:00.000` cho một cột ngày, và bảng in nguyên chuỗi
 * đó. Mười một ký tự cuối không mang thông tin nào mà người đọc cần, nhưng
 * chúng đẩy mọi cột bên phải sang ngang và bắt phải cuộn để thấy con số.
 *
 * Chỉ nhận ĐÚNG khuôn này: một chiều mang tên chi nhánh hay mã đơn không khớp
 * nên không bị đụng tới. Cùng luật `MOC_ISO` mà backend dùng cho khung hỏi đáp.
 */
const MOC_ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):\d{2}(?:\.\d+)?Z?$/;

/**
 * Nhãn của một ô CHIỀU.
 *
 * Tách khỏi `formatCell` chứ không viết thẳng vào đó: ô chiều và ô thước đo
 * hỏng theo hai kiểu khác nhau — một bên là chuỗi cần rút gọn, bên kia là số
 * cần định dạng — và gộp hai luật vào một hàm là chỗ chúng bắt đầu lẫn nhau.
 */
function nhanChieu(cell: string | number | null): string {
  if (cell === null) return '—';
  const chu = String(cell);
  const m = MOC_ISO.exec(chu);
  if (m === null) return chu;

  const [, nam, thang, ngay, gio, phut] = m;
  const d = `${ngay ?? ''}/${thang ?? ''}/${nam ?? ''}`;
  // Nửa đêm = một cột NGÀY, không phải một mốc. Giữ lại giờ ở đó là bịa thêm
  // một độ chính xác mà dữ liệu không có.
  return gio === '00' && phut === '00' ? d : `${d} ${gio ?? ''}:${phut ?? ''}`;
}

function formatCell(
  cell: string | number,
  measure: boolean,
  format: MeasureFormat | undefined,
): React.ReactNode {
  if (!measure) return nhanChieu(cell);

  const n = typeof cell === 'number' ? cell : Number(cell);
  if (!Number.isFinite(n)) return String(cell);

  // Phần trăm: con số trong kho là TỈ LỆ (0,283). Nhân 100 ở đây là việc của
  // tầng hiển thị — SQL vẫn trả tỉ lệ, nên câu lệnh bạn chép ra chạy tay cũng
  // cho đúng con số đó.
  if (format === 'percent') {
    return (
      <span className="tabular-nums">
        {(n * 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} %
      </span>
    );
  }

  return (
    <span className="tabular-nums">{n.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}</span>
  );
}

/**
 * Từ khoá SQL — chỉ những từ Cube thật sự sinh ra, không phải cả từ điển.
 *
 * Danh sách hẹp là có chủ đích: mỗi từ thêm vào là một khả năng tô nhầm một tên
 * cột trùng chữ. Tên trong dấu huyền được xử lý riêng ở `highlight` nên
 * `\`Order\`` không bao giờ bị nhận là từ khoá, nhưng một cột không dấu huyền
 * thì vẫn có thể.
 */
const SQL_KEYWORDS = new Set([
  'SELECT',
  'FROM',
  'WHERE',
  'GROUP',
  'BY',
  'ORDER',
  'LIMIT',
  'OFFSET',
  'LEFT',
  'RIGHT',
  'INNER',
  'OUTER',
  'FULL',
  'CROSS',
  'JOIN',
  'ON',
  'AS',
  'AND',
  'OR',
  'NOT',
  'NULL',
  'IS',
  'IN',
  'ASC',
  'DESC',
  'HAVING',
  'UNION',
  'ALL',
  'DISTINCT',
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
  'WITH',
]);

/**
 * Cắt chuỗi thành các mảnh có màu — thay cho một thư viện tô cú pháp.
 *
 * ─── Vì sao cần, khi đã chuyển sang nền sáng ───────────────────────────────
 *
 * Khối đen cũ đọc được là nhờ TƯƠNG PHẢN. Bỏ nó đi mà không bù gì thì còn lại
 * một mảng chữ đơn sắc cùng độ đậm, và mắt không tách được `LEFT JOIN` khỏi tên
 * bảng — đúng thứ người ta mở khối này ra để tìm.
 *
 * Ba tầng, không hơn: **cấu trúc** (từ khoá) màu nhấn, **nội dung** (tên và giá
 * trị) đậm nhất, **dấu câu** mờ đi. Tô bảy màu như trình soạn thảo sẽ thành ồn
 * trong một khối sáu dòng.
 *
 * ⚠️ Phát ra CẢ phần nằm giữa các match, nếu không câu lệnh sẽ mất ký tự — một
 * lỗi rất dễ mắc và rất khó thấy, vì SQL thiếu một dấu ngoặc vẫn trông như SQL.
 */
const TOKEN =
  /(`[^`]*`)|("(?:[^"\\]|\\.)*")|('(?:[^'\\]|\\.)*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)/g;

function highlight(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let last = 0;
  let key = 0;

  for (const m of text.matchAll(TOKEN)) {
    const at = m.index;
    // Dấu câu, khoảng trắng, xuống dòng — mọi thứ giữa hai match.
    if (at > last) {
      out.push(
        <span key={key++} className="text-slate-400">
          {text.slice(last, at)}
        </span>,
      );
    }
    last = at + m[0].length;

    const cls =
      m[1] !== undefined || m[2] !== undefined || m[3] !== undefined
        ? 'text-slate-900' // tên trong dấu huyền, hoặc chuỗi
        : m[4] !== undefined
          ? 'text-slate-500' // số
          : SQL_KEYWORDS.has(m[0].toUpperCase())
            ? 'font-semibold text-brand-700' // từ khoá
            : 'text-slate-700'; // hàm và mọi từ còn lại

    out.push(
      <span key={key++} className={cls}>
        {m[0]}
      </span>,
    );
  }

  if (last < text.length) {
    out.push(
      <span key={key++} className="text-slate-400">
        {text.slice(last)}
      </span>,
    );
  }
  return out;
}

/**
 * Khối "câu lệnh Cube sinh ra".
 *
 * ─── Vì sao bày SQL ra cho người dùng xem ──────────────────────────────────
 *
 * Tầng ngữ nghĩa là một hộp đen có chủ đích: chọn hai trường, nhận một con số.
 * Nhưng khi con số trông sai — và nó SẼ trông sai, xem cảnh báo khoá trùng ở
 * tab Schemas — thì hộp đen không còn là tiện lợi mà thành bế tắc. Câu SQL là
 * thứ duy nhất phân biệt được "mô hình khai sai" với "dữ liệu vốn thế".
 *
 * Hiện cả hai tầng vì chúng trả lời hai câu khác nhau: truy vấn Cube cho thấy
 * lựa chọn của bạn được dịch thành gì, còn SQL cho thấy phép NỐI nào thực sự
 * chạy — và phép nối mới là chỗ số bị sai.
 */
function SqlPanel({
  // Chỉ nhận PHẦN ĐỌC của mutation, không nhận cả đối tượng: kiểu đầy đủ mang
  // theo kiểu của biến truyền vào `mutate`, thứ khối này không dùng và cũng
  // không nên biết.
  state,
}: {
  state: { isPending: boolean; isError: boolean; error: unknown; data: ExplorerSqlDto | undefined };
}): React.ReactElement {
  const [tab, setTab] = useState<'sql' | 'cube'>('sql');

  if (state.isPending) {
    return (
      <div className="shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500">
        Đang hỏi Cube câu lệnh…
      </div>
    );
  }
  if (state.isError) return <ErrorState message={getApiError(state.error).message} />;
  if (state.data === undefined) return <></>;

  const text = tab === 'sql' ? state.data.sql : state.data.cubeQuery;

  return (
    <div className="shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        {/* Nút gạt dạng phân đoạn, cùng kiểu với các chỗ chọn khác trong sản
            phẩm: nền rãnh `slate-100`, mục đang chọn nổi lên bằng nền trắng. */}
        <div className="flex gap-0.5 rounded-lg bg-slate-100 p-0.5">
          <PanelTab active={tab === 'sql'} onClick={() => setTab('sql')}>
            SQL gửi xuống ClickHouse
          </PanelTab>
          <PanelTab active={tab === 'cube'} onClick={() => setTab('cube')}>
            Truy vấn Cube
          </PanelTab>
        </div>
        <span className="flex-1" />
        {/* Chép được là điều kiện để câu lệnh này DÙNG được: chỗ dùng nó là
            clickhouse-client, để đối chiếu con số ngoài phạm vi ứng dụng. */}
        <CopyButton text={text} />
      </div>

      {/*
       * Nền SÁNG, không phải khối đen như bản đầu.
       *
       * Cả sản phẩm này chỉ dùng bề mặt sáng — mã ở tab Schemas là `bg-slate-100`,
       * khối lệnh khi Cube tắt là `bg-amber-100`. Một khối đen giữa trang trắng
       * không đọc thành "đây là mã", nó đọc thành "chỗ này thuộc về giao diện
       * khác".
       *
       * Đổi sang nền sáng thì mất luôn độ tương phản vốn giúp phân biệt từ khoá
       * với tên cột, nên phải bù lại bằng SẮC ĐỘ — xem `highlight`.
       */}
      <pre className="max-h-72 overflow-auto border-y border-slate-200 bg-slate-50 px-4 py-3 font-mono text-xs leading-relaxed">
        {highlight(text)}
      </pre>

      <div className="space-y-1.5 px-4 py-2.5 text-xs text-slate-500">
        {tab === 'sql' && state.data.params.length > 0 && (
          <p>
            <span className="font-medium text-slate-600">Tham số thay vào dấu ?:</span>{' '}
            <code className="rounded bg-slate-100 px-1 py-0.5 text-slate-700">
              {JSON.stringify(state.data.params)}
            </code>
          </p>
        )}
        <p>
          Câu lệnh này do Cube sinh từ{' '}
          <strong className="font-medium text-slate-600">
            quan hệ bạn khai ở tab Relationship
          </strong>{' '}
          và định nghĩa thước đo ở tab Schemas — lựa chọn ở đây chỉ quyết định phần{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 text-slate-700">SELECT</code>. Nếu phép{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 text-slate-700">JOIN</code> trông không
          đúng, chỗ sửa là tab Relationship.
        </p>
      </div>
    </div>
  );
}

/**
 * Chép kèm PHẢN HỒI.
 *
 * Bản đầu chép xong không đổi gì trên màn hình, nên người dùng bấm lần hai để
 * chắc — mà lần hai cũng không đổi gì. Một thao tác không để lại dấu vết thì
 * không phân biệt được với một thao tác hỏng.
 */
function CopyButton({ text }: { text: string }): React.ReactElement {
  const [copied, setCopied] = useState(false);

  // Dọn hẹn giờ khi component biến mất (người dùng bấm "Ẩn câu lệnh" ngay sau
  // khi chép) — nếu không React cảnh báo cập nhật state trên cây đã gỡ.
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => setCopied(true));
      }}
    >
      {copied ? <span className="text-green-700">Đã chép</span> : 'Chép'}
    </Button>
  );
}

function PanelTab({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
        active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
      }`}
    >
      {children}
    </button>
  );
}

/**
 * Bộ chọn trường — chia theo BẢNG, không chia theo vai trò đoán được.
 *
 * ═══ Vì sao bỏ hai khối "Chiều" và "Thước đo" ══════════════════════════════
 *
 * Bản trước xếp trường thành hai khối theo vai trò mà backend ĐOÁN ra lúc thêm
 * bảng vào mô hình: cột số vào "Thước đo", cột chữ và ngày vào "Chiều", trừ khi
 * từ cuối của tên nghe như một định danh (`id`, `code`…) — xem
 * `classifyColumn.ts`. Người dùng nói thẳng chỗ hỏng:
 *
 *     "sắp xếp theo sheet dữ liệu chứ ko tự đoán dim vs measure"
 *
 * Người nạp dữ liệu nhớ theo BẢNG — họ là người đã nạp từng bảng vào — chứ
 * không nhớ hệ thống đã xếp `Postal Code` vào khối nào. Hai khối tách đôi một
 * bảng khiến đi tìm một cột phải tìm ở hai chỗ.
 *
 * Bảng trường của trình dựng đã đổi theo hướng này từ §10.10, và hai bộ chọn
 * trường của cùng một mô hình mà xếp khác nhau thì người dùng phải học hai lần
 * — nên chúng dùng chung `groupBySheet` (xem `features/datamodels/sheets.ts`).
 *
 * ⚠️ Đây là thay đổi CÁCH HIỂN THỊ. Truy vấn vẫn gửi `dimensionIds` và
 * `measureIds` riêng, backend không đổi một dòng nào: chiều vẫn là chiều, thước
 * đo vẫn là thước đo. Ký hiệu `Σ` đầu dòng và câu phép tính dưới tên là chỗ nói
 * ra điều đó.
 */
function BangTruong({
  dimensions,
  measures,
  chonChieu,
  chonThuocDo,
  onToggle,
  moTa,
}: {
  dimensions: ExplorerFieldDto[];
  measures: ExplorerFieldDto[];
  /**
   * Hai tập RIÊNG, không gộp làm một.
   *
   * Mã chiều đến từ bảng cột còn mã thước đo đến từ bảng thước đo, nên hai bên
   * trùng số là chuyện bình thường. Gộp một tập thì tích "Row ID" có thể làm
   * sáng luôn một thước đo tình cờ cùng mã.
   */
  chonChieu: Set<number>;
  chonThuocDo: Set<number>;
  onToggle: (kind: LoaiTruong, id: number) => void;
  /**
   * Câu "con số này tính từ đâu ra", dựng lại mỗi lần render.
   *
   * Hàm chứ không phải chuỗi dựng sẵn: phép gộp đổi được ngay trên màn hình,
   * nên câu mô tả phải đọc `aggs` ở thời điểm render. Trả `null` cho chiều —
   * chiều không gộp gì cả, thêm một dòng chữ dưới nó chỉ tổ ồn.
   */
  moTa: (field: ExplorerFieldDto) => string | null;
}): React.ReactElement {
  const sheets = groupBySheet(dimensions, measures);

  return (
    <section>
      <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Trường</h3>
      <p className="mt-0.5 mb-2 text-xs leading-snug text-slate-400">
        Tích vào trường để đưa vào truy vấn. <span className="font-semibold">Σ</span> là trường đã
        gộp sẵn — chọn nó là ra một con số.
      </p>

      {sheets.length === 0 ? (
        <p className="text-xs text-slate-400">
          Mô hình này chưa có trường nào. Kiểm ở tab Schemas.
        </p>
      ) : (
        <div className="space-y-3">
          {sheets.map((sheet) => (
            <div key={sheet.name}>
              {/* Tên BẢNG thôi: tên mô hình đã ở tiêu đề trang, lặp lại nó
                  trước mỗi nhóm chỉ đẩy phần khác nhau ra ngoài mép cắt chữ. */}
              <div className="mb-1 truncate text-xs font-medium text-slate-600" title={sheet.name}>
                {shortName(sheet.name)}
              </div>
              <ul className="space-y-0.5">
                {sheet.fields.map(({ field, kind }) => {
                  const mota = kind === 'measure' ? moTa(field) : null;
                  const chon = kind === 'measure' ? chonThuocDo : chonChieu;
                  return (
                    <li key={`${kind}-${field.id}`}>
                      {/* `items-start` chứ không `items-center`: ô tích phải
                          thẳng hàng với TÊN, không trôi xuống giữa khối hai
                          dòng khi có câu mô tả. */}
                      <label className="flex cursor-pointer items-start gap-2 rounded px-1.5 py-1 text-sm hover:bg-slate-50">
                        <input
                          type="checkbox"
                          checked={chon.has(field.id)}
                          onChange={() => onToggle(kind, field.id)}
                          className="mt-1 rounded border-slate-300"
                        />
                        <TypeGlyph field={field} kind={kind} />
                        <span className="min-w-0">
                          <span className="block text-slate-700">{field.label}</span>
                          {mota !== null && (
                            <span className="block text-xs leading-snug text-slate-500">
                              {mota}
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}

      {measures.length > 0 && (
        <p className="mt-2.5 border-t border-slate-100 px-1.5 pt-2 text-xs leading-snug text-slate-400">
          Trường có Σ được tạo sẵn lúc thêm bảng vào mô hình: mỗi cột số một phép gộp, mỗi bảng một
          phép đếm dòng. Đổi phép cho riêng truy vấn này ở khối Cách tính, hoặc sửa hẳn ở tab
          Schemas.
        </p>
      )}
    </section>
  );
}

/**
 * Bảng chọn PHÉP TÍNH cho từng thước đo đang chọn — §10.7.
 *
 * ─── Vì sao ở đây chứ không chỉ ở tab Schemas ──────────────────────────────
 *
 * Tab Schemas khai phép gộp cho CẢ MÔ HÌNH: đổi ở đó là đổi cho mọi người, và
 * phải Lưu rồi mới quay lại đây xem được. Nhưng "tổng doanh thu" với "doanh thu
 * trung bình mỗi đơn" là hai CÂU HỎI, không phải hai cấu hình — người ta hỏi cả
 * hai trong cùng một buổi, và có khi hai người hỏi hai kiểu cùng lúc.
 *
 * Nên ở đây là lựa chọn TẠM: chỉ áp cho truy vấn sắp chạy, không ghi vào mô
 * hình. Đóng tab là mất, và đó đúng là điều mong đợi.
 *
 * ─── Vì sao là hàng nút, không phải ô sổ xuống ─────────────────────────────
 *
 * Một ô sổ xuống giấu hết lựa chọn sau một cú bấm, nên người dùng không biết là
 * mình đổi được gì nếu không mở ra thử. Hàng nút bày sẵn TẤT CẢ: nhìn một cái
 * là biết cột này hỏi được những gì.
 *
 * Bản trước gom ba phép hay dùng ra ngoài và giấu phần còn lại sau nút "Thêm".
 * Bỏ đi theo yêu cầu: một nút "Thêm" vẫn là một cú bấm chắn giữa người dùng và
 * thứ họ đang tìm, và nó đánh đổi khả năng nhìn thấy lấy sự gọn gàng — đúng cái
 * đánh đổi mà khối này sinh ra để tránh.
 */
function AggBar({
  field,
  value,
  onPick,
}: {
  field: ExplorerFieldDto;
  value: MeasureAgg | undefined;
  onPick: (agg: MeasureAgg) => void;
}): React.ReactElement {
  // `field.agg` là phép mô hình đang khai — nút đó sáng khi người dùng chưa đổi
  // gì. Không có nó thì hàng nút mở ra không nút nào sáng, trong khi con số trên
  // bảng vẫn đang tính bằng một phép cụ thể mà giao diện không nói ra.
  const current = value ?? field.agg;

  function nut(agg: MeasureAgg): React.ReactElement {
    const on = current === agg;
    return (
      <button
        key={agg}
        type="button"
        // Chú thích gốc của trình duyệt: không cần thư viện, không vướng z-index
        // và đọc được bằng trình đọc màn hình.
        title={MEASURE_AGG_HINTS[agg]}
        aria-pressed={on}
        onClick={() => onPick(agg)}
        className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
          on
            ? 'text-brand-800 border-brand-500 bg-brand-50'
            : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
        }`}
      >
        {MEASURE_AGG_LABELS[agg]}
      </button>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="min-w-32 text-sm text-slate-700">{field.label}</span>
      <div
        role="group"
        aria-label={`Phép tính của ${field.label}`}
        className="flex flex-wrap gap-1"
      >
        {(field.availableAggs ?? []).map(nut)}
      </div>
    </div>
  );
}

export default function ExplorerTab(): React.ReactElement {
  const { moHinh: model, ghiKetQua } = useOutletContext<NgoaiCanhMoHinh>();

  const status = useExplorerStatus(model.id);
  const fields = useExplorerFields(model.id);
  const run = useRunQuery(model.id);

  const [dimensions, setDimensions] = useState<Set<number>>(new Set());
  const [measures, setMeasures] = useState<Set<number>>(new Set());
  /**
   * Phép tính người dùng chọn tại chỗ, theo id thước đo.
   *
   * Bỏ tích một thước đo KHÔNG xoá mục của nó ở đây: tích lại thì lựa chọn cũ
   * còn nguyên, mà đó là điều người ta mong đợi khi bật tắt vài cột để so. Việc
   * lọc bỏ id không được chọn diễn ra lúc dựng payload.
   */
  const [aggs, setAggs] = useState<Map<number, MeasureAgg>>(new Map());
  const [queryError, setQueryError] = useState<string | null>(null);
  const [showSql, setShowSql] = useState(false);
  const sql = useQuerySql(model.id);

  /*
   * Báo bảng vừa chạy lên trang cha, để khung hỏi đáp trả lời được về NÓ.
   *
   * Khai ở đây thì vô ích: `useKhaiNguCanh` là phép gán đè, mà effect React
   * chạy từ con lên cha — trang cha luôn ghi sau và xoá mất. Xem khối chú thích
   * ở `DataModelPage`, chỗ `ketQuaKhamPha`.
   *
   * Hàm dọn trả `null` khi rời tab: để lại bảng cũ nghĩa là khung trả lời bằng
   * một kết quả không còn trên màn hình nữa — đúng loại sai mà cả tính năng
   * này dựng lên để chặn.
   */
  useEffect(() => {
    ghiKetQua(run.data ?? null);
    return () => {
      ghiKetQua(null);
    };
  }, [ghiKetQua, run.data]);

  /**
   * Tích hoặc bỏ tích một trường.
   *
   * Tính tập MỚI ra biến trước rồi mới `setState`, thay vì dùng dạng hàm cập
   * nhật: khối xem câu lệnh phải hỏi lại NGAY với lựa chọn vừa đổi, mà dạng hàm
   * cập nhật thì giá trị mới chỉ có ở lần render sau. Câu SQL cũ nằm cạnh một
   * lựa chọn mới còn tệ hơn không hiện gì — nó nói sai một cách rất thuyết phục.
   */
  /**
   * Payload gửi đi — MỘT chỗ duy nhất dựng nó.
   *
   * Chạy truy vấn và xem câu lệnh SQL phải gửi y hệt nhau, nếu không thì câu
   * lệnh hiện ra không phải câu lệnh sẽ chạy. Lỗi đó không báo gì cả, nó chỉ
   * khiến màn "xem câu lệnh" nói sai một cách rất thuyết phục.
   */
  function payload(d: Set<number>, m: Set<number>): ExplorerQueryDto {
    return {
      dimensionIds: [...d],
      measureIds: [...m],
      measureAggs: [...m].flatMap((id) => {
        const agg = aggs.get(id);
        return agg === undefined ? [] : [{ id, agg }];
      }),
    };
  }

  /** Chạy truy vấn chính. */
  function chay(p: ExplorerQueryDto): void {
    setQueryError(null);
    run.mutate(p, { onError: (err) => setQueryError(getApiError(err).message) });
  }

  function toggle(kind: 'dimension' | 'measure', id: number): void {
    const next = new Set(kind === 'dimension' ? dimensions : measures);
    if (next.has(id)) next.delete(id);
    else next.add(id);

    if (kind === 'dimension') setDimensions(next);
    else setMeasures(next);

    if (!showSql) return;

    const d = kind === 'dimension' ? next : dimensions;
    const m = kind === 'measure' ? next : measures;
    if (d.size + m.size === 0) setShowSql(false);
    else sql.mutate(payload(d, m));
  }

  /**
   * Đổi phép tính của một thước đo.
   *
   * Cố ý KHÔNG tự chạy lại truy vấn — cùng lý do `useRunQuery` là mutation chứ
   * không phải query: mỗi lần bấm là một lượt quét ClickHouse, và người dùng
   * hay bấm thử vài phép liền nhau trước khi thật sự muốn xem kết quả.
   *
   * Câu lệnh SQL thì cập nhật ngay nếu khối đó đang mở, vì nó rẻ và vì một câu
   * lệnh cũ nằm cạnh một lựa chọn mới là thứ đọc ra sai.
   */
  function pickAgg(measureId: number, agg: MeasureAgg): void {
    const next = new Map(aggs);
    next.set(measureId, agg);
    setAggs(next);

    if (!showSql) return;
    sql.mutate({
      dimensionIds: [...dimensions],
      measureIds: [...measures],
      measureAggs: [...measures].flatMap((id) => {
        const a = id === measureId ? agg : next.get(id);
        return a === undefined ? [] : [{ id, agg: a }];
      }),
    });
  }

  // Cube chưa chạy — nói đúng lệnh phải gõ, và nói cả những gì vẫn dùng được.
  // Cùng tiền lệ `pingClickhouse` của §9, vốn tồn tại vì bài học MinIO: khi một
  // service phía sau tắt, thứ người dùng thấy là "Có lỗi không xác định" — một
  // câu không dẫn tới bất kỳ hành động nào.
  if (status.data !== undefined && !status.data.cubeReady) {
    return (
      <CubeOfflineNotice
        command={status.data.command}
        onRetry={() => void status.refetch()}
        retrying={status.isFetching}
      >
        Hai tab <strong>Cấu trúc</strong> và <strong>Quan hệ</strong> vẫn dùng được bình thường —
        chúng không cần Cube.
      </CubeOfflineNotice>
    );
  }

  if (fields.isError) return <ErrorState message={getApiError(fields.error).message} />;
  if (fields.isPending) return <TableSkeleton rows={6} />;

  const canRun = dimensions.size + measures.size > 0;
  const result = run.data;

  // Thước đo ĐANG CHỌN và đổi được phép. Lọc theo `fields` chứ không theo `aggs`
  // để giữ đúng thứ tự của bộ chọn bên trái — thứ tự bấm thì đổi mỗi lần.
  const doiPhepDuoc = (fields.data?.measures ?? []).filter(
    (m) => measures.has(m.id) && (m.availableAggs?.length ?? 0) > 0,
  );

  return (
    <div className="flex h-full min-h-0 gap-5">
      <aside className="w-64 shrink-0 space-y-5 overflow-y-auto border-r border-slate-200 pr-4">
        {/*
         * Mỗi thước đo mang theo PHÉP TÍNH của nó ngay dưới tên.
         *
         * Thước đo gieo sẵn trùng tên với cột nó gộp, nên nếu không có dòng
         * này thì "Total amount" trong bộ chọn và "Total amount" trong dữ liệu
         * là hai dòng chữ y hệt — một cái là tiền của MỘT đơn, cái kia là tổng
         * tiền của cả nhóm. Xem `MeasureSourceDto`.
         */}
        <BangTruong
          dimensions={fields.data?.dimensions ?? []}
          measures={fields.data?.measures ?? []}
          chonChieu={dimensions}
          chonThuocDo={measures}
          onToggle={toggle}
          moTa={(field) =>
            field.nguon === undefined || field.agg === undefined
              ? null
              : // Tên bảng RÚT GỌN: tiêu đề nhóm ngay trên đã nói bảng nào, và
                // "Đếm số dòng của bảng Global-Superstore · Orders" dài tới mức
                // xuống hai dòng cho một câu không thêm tin gì. Bảng KẾT QUẢ thì
                // vẫn dùng tên đầy đủ — ở đó không có nhóm nào nói hộ.
                moTaThuocDo(
                  field.nguon,
                  aggs.get(field.id) ?? field.agg,
                  shortName(field.datasetName),
                )
          }
        />
      </aside>

      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="flex items-center gap-3">
          <Button
            variant="primary"
            disabled={!canRun}
            loading={run.isPending}
            onClick={() => chay(payload(dimensions, measures))}
          >
            Chạy truy vấn
          </Button>
          {/* Xem câu lệnh KHÔNG đòi phải chạy truy vấn trước: khi một truy vấn
              nặng đang làm bạn nghi ngờ mô hình, thứ cần xem là câu lệnh, và bắt
              chạy nó xong mới được xem là bắt trả giá hai lần. */}
          <Button
            disabled={!canRun}
            loading={sql.isPending}
            onClick={() => {
              if (showSql) {
                setShowSql(false);
                return;
              }
              setShowSql(true);
              sql.mutate(payload(dimensions, measures));
            }}
          >
            {showSql ? 'Ẩn câu lệnh' : 'Xem câu lệnh SQL'}
          </Button>
          <span className="text-sm text-slate-500">
            {dimensions.size} chiều · {measures.size} thước đo
          </span>
        </div>

        {/* Bảng chọn phép tính — chỉ hiện khi có thứ để chọn.
            Thước đo tính toán và thước đo đếm dòng có `availableAggs` rỗng, nên
            một truy vấn chỉ gồm chúng sẽ không thấy khối này thay vì thấy một
            khối trống không giải thích được. */}
        {doiPhepDuoc.length > 0 && (
          <div className="shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
            <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Cách tính
            </h3>
            <div className="space-y-2">
              {doiPhepDuoc.map((field) => (
                <AggBar
                  key={field.id}
                  field={field}
                  value={aggs.get(field.id)}
                  onPick={(agg) => pickAgg(field.id, agg)}
                />
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Chỉ áp cho truy vấn này. Muốn đổi cho cả mô hình thì sửa ở tab{' '}
              <strong>Cấu trúc</strong>.
            </p>
          </div>
        )}

        {showSql && <SqlPanel state={sql} />}

        {queryError !== null && <ErrorState message={queryError} />}

        {result === undefined && queryError === null && (
          <EmptyState
            title="Chọn chiều và thước đo rồi bấm Chạy"
            hint="Truy vấn chạy trên ClickHouse qua Cube.js — Cube tự sinh câu SQL và tự nối các bảng theo quan hệ bạn đã khai."
          />
        )}

        {result !== undefined && (
          // `flex ... min-h-0` để bảng bên trong nhận đúng chỗ còn lại và tự
          // cuộn, thay vì hộp này cuộn lồng thêm một tầng nữa.
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            {result.truncated && (
              <div className="shrink-0">
                {/* Chạm trần nghĩa là RẤT CÓ THỂ còn dữ liệu. Nói ra chứ không
                    để người dùng tin rằng họ đang nhìn toàn bộ. */}
                <Badge tone="warning">đã cắt bớt — còn dữ liệu chưa lấy hết</Badge>
              </div>
            )}
            <TableWrap fill>
              <THead>
                <Tr>
                  {result.columns.map((column) => (
                    <Th
                      key={`${column.kind}-${column.id}`}
                      align={column.kind === 'measure' ? 'right' : 'left'}
                      // Phép tính đã tạo ra cột này, do backend dựng với phép
                      // THẬT SỰ chạy. Tiêu đề "Total amount" trên một cột tổng
                      // là chỗ dễ đọc thành "tiền của một đơn" nhất.
                      {...(column.mota === undefined ? {} : { title: column.mota })}
                    >
                      {column.label}
                    </Th>
                  ))}
                </Tr>
              </THead>
              <TBody>
                {result.rows.map((row, rowIndex) => (
                  // Chỉ số làm khoá: kết quả tổng hợp không có định danh tự
                  // nhiên nào, và bảng được vẽ lại toàn bộ mỗi lần chạy.
                  <Tr key={rowIndex}>
                    {row.map((cell, cellIndex) => {
                      const column = result.columns[cellIndex];
                      const measure = column?.kind === 'measure';
                      return (
                        <Td key={cellIndex} align={measure ? 'right' : 'left'}>
                          {cell === null ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            formatCell(cell, measure, column?.format)
                          )}
                        </Td>
                      );
                    })}
                  </Tr>
                ))}
              </TBody>
            </TableWrap>
            {result.rows.length === 0 && (
              <p className="shrink-0 text-sm text-slate-500">
                Truy vấn chạy được nhưng không có dòng nào khớp.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
