import { describe, expect, it } from 'vitest';

import { ghimTrongManHinh } from '../src/features/chat/keoTha';

/*
 * Bài kiểm này canh ĐÚNG MỘT thứ: kéo xong widget vẫn còn trên màn hình.
 *
 * Đó là chỗ hỏng thì không gỡ ra được — kéo bong bóng ra ngoài mép là mất
 * luôn tay cầm, người dùng không còn cách nào kéo nó về ngoài tải lại trang.
 * Phần Pointer Events còn lại không có ở đây vì nó là dây nối sự kiện của
 * trình duyệt, kiểm nó là kiểm trình duyệt.
 */

/** Màn hình 1000×800, bong bóng 180×56 nằm sẵn ở góc phải dưới (`right-4 bottom-4`). */
const MAN_HINH = { width: 1000, height: 800 };
const BONG_BONG = { left: 804, top: 728, width: 180, height: 56 };
const LE = 8;

describe('ghimTrongManHinh', () => {
  it('không đụng gì khi kéo trong lòng màn hình', () => {
    expect(ghimTrongManHinh({ x: -300, y: -200 }, BONG_BONG, MAN_HINH, LE)).toEqual({
      x: -300,
      y: -200,
    });
  });

  it('ghim lại khi kéo vượt mép TRÁI', () => {
    // Kéo sang trái 5000px: mép trái phải dừng đúng ở `LE`.
    const r = ghimTrongManHinh({ x: -5000, y: 0 }, BONG_BONG, MAN_HINH, LE);
    expect(BONG_BONG.left + r.x).toBe(LE);
  });

  it('ghim lại khi kéo vượt mép PHẢI', () => {
    const r = ghimTrongManHinh({ x: 5000, y: 0 }, BONG_BONG, MAN_HINH, LE);
    expect(BONG_BONG.left + r.x + BONG_BONG.width).toBe(MAN_HINH.width - LE);
  });

  it('ghim lại khi kéo vượt mép TRÊN và mép DƯỚI', () => {
    const tren = ghimTrongManHinh({ x: 0, y: -5000 }, BONG_BONG, MAN_HINH, LE);
    expect(BONG_BONG.top + tren.y).toBe(LE);

    const duoi = ghimTrongManHinh({ x: 0, y: 5000 }, BONG_BONG, MAN_HINH, LE);
    expect(BONG_BONG.top + duoi.y + BONG_BONG.height).toBe(MAN_HINH.height - LE);
  });

  it('hai trục ghim độc lập nhau', () => {
    // Vượt mép trái, nhưng trục dọc vẫn trong lòng màn hình thì giữ nguyên.
    const r = ghimTrongManHinh({ x: -5000, y: -100 }, BONG_BONG, MAN_HINH, LE);
    expect(BONG_BONG.left + r.x).toBe(LE);
    expect(r.y).toBe(-100);
  });

  /*
   * ⚠ Ca QUAN TRỌNG NHẤT — nó khoá thứ tự `max(min, min(max, v))` trong hàm.
   *
   * Khung chat cao hơn màn hình (điện thoại xoay ngang) thì không có khoảng
   * dịch nào thoả cả hai mép, và hàm phải chọn mép nào để hy sinh. Nó giữ mép
   * TRÊN, vì thanh tiêu đề chính là tay cầm: mất mép dưới thì vẫn kéo được,
   * mất mép trên thì widget chết cứng tại chỗ.
   *
   * Đảo thứ tự hai hàm `min`/`max` trong `ghimTrongManHinh` là ca này đỏ.
   */
  it('phần tử CAO HƠN màn hình thì giữ mép TRÊN, không giữ mép dưới', () => {
    const khungCao = { left: 100, top: 10, width: 300, height: 2000 };
    const r = ghimTrongManHinh({ x: 0, y: 500 }, khungCao, MAN_HINH, LE);
    expect(khungCao.top + r.y).toBe(LE);
  });

  it('phần tử RỘNG HƠN màn hình thì giữ mép TRÁI', () => {
    const khungRong = { left: 10, top: 100, width: 3000, height: 200 };
    const r = ghimTrongManHinh({ x: 500, y: 0 }, khungRong, MAN_HINH, LE);
    expect(khungRong.left + r.x).toBe(LE);
  });
});
