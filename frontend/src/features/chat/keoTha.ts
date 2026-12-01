import { useCallback, useLayoutEffect, useEffect, useRef, useState } from 'react';

/** Khoảng dịch so với chỗ CSS đặt sẵn — không phải toạ độ tuyệt đối. */
export interface Lech {
  x: number;
  y: number;
}

const KHONG_LECH: Lech = { x: 0, y: 0 };

/**
 * Nhúc nhích dưới ngần này pixel vẫn tính là một cú BẤM, không phải cú kéo.
 *
 * Bong bóng vừa là tay cầm vừa là cái nút mở khung, nên hai hành vi phải phân
 * biệt được bằng chính cử chỉ. Ngón tay trên điện thoại gần như không bao giờ
 * bấm đứng yên tuyệt đối — không có ngưỡng thì mỗi lần chạm là một cú kéo dài
 * vài pixel và cái nút không bao giờ mở được nữa.
 */
const NGUONG_KEO = 4;

/** Luôn chừa ngần này pixel để widget không dính sát mép màn hình. */
const LE = 8;

/**
 * Ghim khoảng dịch sao cho phần tử còn nằm trong màn hình.
 *
 * ⚠ Đây là chốt chống một lỗi KHÔNG GỠ RA ĐƯỢC: kéo bong bóng ra ngoài mép là
 * mất luôn tay cầm, và người dùng không còn cách nào kéo nó về — chỉ còn cách
 * tải lại trang. Nên mọi đường đổi `lech` đều phải đi qua hàm này.
 *
 * `goc` là hình chữ nhật của phần tử khi `lech` bằng 0, tức chỗ CSS đặt nó.
 * Tách ra làm tham số chứ không đo bên trong để hàm thuần tính toán — đó là
 * thứ `tests/keoTha.test.ts` kiểm được mà không cần dựng DOM.
 */
export function ghimTrongManHinh(
  lech: Lech,
  goc: { left: number; top: number; width: number; height: number },
  manHinh: { width: number; height: number },
  le: number = LE,
): Lech {
  /*
   * Thứ tự `max(min, min(max, v))` CÓ CHỦ Ý, không đảo được.
   *
   * Phần tử to hơn màn hình (khung chat trên điện thoại nằm ngang) thì cận
   * dưới vượt cận trên, và lúc đó biểu thức này trả về cận DƯỚI — tức ghim mép
   * trái/trên vào trong màn hình. Viết ngược lại `min(max, max(min, v))` thì
   * nó ghim mép phải/dưới, đẩy phần đầu khung ra ngoài: người dùng mất thanh
   * tiêu đề, mà thanh tiêu đề chính là tay cầm.
   */
  const ghim = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
  return {
    x: ghim(lech.x, le - goc.left, manHinh.width - le - goc.width - goc.left),
    y: ghim(lech.y, le - goc.top, manHinh.height - le - goc.height - goc.top),
  };
}

export interface KeoTha {
  /**
   * Gắn vào phần tử ĐƯỢC DI CHUYỂN.
   *
   * Ref HÀM chứ không phải `RefObject`, để một `RefObject<HTMLElement>` khỏi
   * phải ép kiểu ở mỗi nơi dùng: bong bóng là `<button>`, khung chat là
   * `<section>`, và một hàm nhận `HTMLElement` thì nhận được cả hai.
   */
  ref: (el: HTMLElement | null) => void;
  /** Gắn vào phần tử ĐƯỢC DI CHUYỂN, cạnh `ref`. */
  style: React.CSSProperties;
  /** Trải vào TAY CẦM — có thể là chính phần tử đó, hoặc thanh tiêu đề của nó. */
  tayCam: {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => void;
    onClickCapture: (e: React.MouseEvent<HTMLElement>) => void;
    style: React.CSSProperties;
  };
}

/**
 * Kéo một widget `position: fixed` đi chỗ khác, bằng Pointer Events.
 *
 * ═══ Vì sao `transform` chứ không sửa `top`/`left` ═════════════════════════
 *
 * Bong bóng và khung chat đang được đặt bằng `right-4 bottom-4`, kèm cả
 * `max-h-[calc(100vh-2rem)]` và `max-w-[calc(100vw-2rem)]`. Đổi sang toạ độ
 * tuyệt đối là phải tính lại toàn bộ mớ đó cho đúng ở mọi cỡ màn hình. Một
 * `transform: translate3d` nằm ĐÈ LÊN cách đặt cũ: CSS vẫn giữ nguyên trách
 * nhiệm neo và giới hạn kích thước, hook này chỉ nói "dịch thêm bấy nhiêu".
 * Nó cũng không gây reflow — trình duyệt chạy translate trên GPU.
 *
 * ═══ Vì sao chỉ bắt con trỏ SAU khi vượt ngưỡng ═══════════════════════════
 *
 * `setPointerCapture` ngay ở `pointerdown` sẽ dồn mọi sự kiện về tay cầm, và
 * sự kiện `click` sau đó không còn chắc chắn tới được đúng cái nút bên dưới —
 * mà tay cầm ở đây PHỦ LÊN nút mở khung và nút thu khung. Hoãn việc bắt con
 * trỏ tới lúc đã biết chắc đây là một cú kéo thì cú bấm thường đi nguyên vẹn
 * qua đường mặc định của trình duyệt, không cần dàn xếp gì thêm.
 */
export function useKeoTha(): KeoTha {
  const el = useRef<HTMLElement | null>(null);
  const ref = useCallback((n: HTMLElement | null): void => {
    el.current = n;
  }, []);
  const [lech, datLech] = useState<Lech>(KHONG_LECH);

  /** Phiên kéo đang chạy. `null` nghĩa là con trỏ đang không giữ tay cầm. */
  const phien = useRef<{
    x0: number;
    y0: number;
    lech0: Lech;
    goc: { left: number; top: number; width: number; height: number };
    that: boolean;
  } | null>(null);

  /** Vừa kéo xong — dùng để nuốt đúng một cú `click` sinh ra khi thả tay. */
  const vuaKeo = useRef(false);

  /*
   * Ghim lại sau MỌI lần render, không chỉ khi kéo.
   *
   * Hai chuyện làm lệch cũ thành lệch sai mà không có cú kéo nào: đổi cỡ cửa
   * sổ, và bong bóng mở ra thành khung chat (56px cao thành 544px cao, cùng
   * một `lech`). Kéo bong bóng sang sát mép trái rồi bấm mở, nếu không ghim
   * lại thì khung chat rộng 368px văng hẳn ra ngoài mép trái.
   *
   * Thoát sớm khi không phải ghim gì — nếu không thì `setState` trong
   * `useLayoutEffect` chạy sau mọi render sẽ thành vòng lặp vô tận.
   */
  const ghimLai = useCallback((): void => {
    if (el.current === null) return;
    const r = el.current.getBoundingClientRect();
    const moi = ghimTrongManHinh(
      lech,
      { left: r.left - lech.x, top: r.top - lech.y, width: r.width, height: r.height },
      { width: window.innerWidth, height: window.innerHeight },
    );
    if (moi.x !== lech.x || moi.y !== lech.y) datLech(moi);
  }, [lech]);

  useLayoutEffect(ghimLai);

  useEffect(() => {
    window.addEventListener('resize', ghimLai);
    return () => {
      window.removeEventListener('resize', ghimLai);
    };
  }, [ghimLai]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>): void => {
      // Chỉ nút trái / một ngón. Chuột phải và nút giữa để nguyên cho trình duyệt.
      if (el.current === null || e.button !== 0) return;
      const r = el.current.getBoundingClientRect();
      phien.current = {
        x0: e.clientX,
        y0: e.clientY,
        lech0: lech,
        goc: { left: r.left - lech.x, top: r.top - lech.y, width: r.width, height: r.height },
        that: false,
      };
    },
    [lech],
  );

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLElement>): void => {
    const p = phien.current;
    if (p === null) return;
    const dx = e.clientX - p.x0;
    const dy = e.clientY - p.y0;
    if (!p.that) {
      if (Math.hypot(dx, dy) < NGUONG_KEO) return;
      p.that = true;
      // Từ đây mới giữ con trỏ: kéo ra ngoài tay cầm, ra cả ngoài cửa sổ, vẫn theo.
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    datLech(
      ghimTrongManHinh({ x: p.lech0.x + dx, y: p.lech0.y + dy }, p.goc, {
        width: window.innerWidth,
        height: window.innerHeight,
      }),
    );
  }, []);

  const onPointerUp = useCallback((): void => {
    vuaKeo.current = phien.current?.that === true;
    phien.current = null;
  }, []);

  /*
   * Nuốt cú `click` sinh ra ở cuối một cú kéo.
   *
   * Thả tay sau khi kéo thì trình duyệt vẫn bắn `click`, và cái nút nằm dưới
   * tay cầm sẽ tưởng mình vừa được bấm — kéo bong bóng đi là khung chat tự mở
   * ra. Bắt ở pha CAPTURE để chặn trước khi sự kiện xuống tới nút đó.
   */
  const onClickCapture = useCallback((e: React.MouseEvent<HTMLElement>): void => {
    if (!vuaKeo.current) return;
    vuaKeo.current = false;
    e.preventDefault();
    e.stopPropagation();
  }, []);

  return {
    ref,
    style: { transform: `translate3d(${String(lech.x)}px, ${String(lech.y)}px, 0)` },
    tayCam: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: onPointerUp,
      onClickCapture,
      // `touch-action: none` là BẮT BUỘC, không phải trang trí: thiếu nó thì
      // trên điện thoại trình duyệt cuộn trang thay vì để widget đi theo ngón.
      style: { touchAction: 'none', cursor: 'grab' },
    },
  };
}
