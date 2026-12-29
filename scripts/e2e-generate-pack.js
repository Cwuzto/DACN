const fs = require('fs');
const path = require('path');
const puppeteer = require(path.resolve(__dirname, '../backend/node_modules/puppeteer'));

const PACK_DIR = path.resolve(__dirname, '../filebaocao/e2e_pack');

function ensureDir(dir) {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
}

function copyRealFiles() {
    const copies = [
        {
            src: path.resolve(__dirname, '../filebaocao/mẫu nộp báo cáo/23_Tạ Gia Bảo_D22CNTT04_Báo cáo.pdf'),
            dest: path.join(PACK_DIR, '23_TaGiaBao_D22CNTT04_BaoCao.pdf'),
        },
        {
            src: path.resolve(__dirname, '../filebaocao/mẫu nộp báo cáo/23_Tạ Gia Bảo_D22CNTT04_Báo cáo.docx'),
            dest: path.join(PACK_DIR, '23_TaGiaBao_D22CNTT04_BaoCao.docx'),
        },
        {
            src: path.resolve(__dirname, '../filebaocao/mẫu nộp báo cáo/23_Tạ Gia Bảo_D22CNTT04_Thuyết trình.pptx'),
            dest: path.join(PACK_DIR, '23_TaGiaBao_D22CNTT04_ThuyetTrinh.pptx'),
        },
        {
            src: path.resolve(__dirname, '../filebaocao/upload/video.mp4'),
            dest: path.join(PACK_DIR, '23_TaGiaBao_D22CNTT04_VideoDemo.mp4'),
        },
    ];

    for (const item of copies) {
        if (!fs.existsSync(item.src)) {
            throw new Error(`Missing source file: ${item.src}`);
        }
        fs.copyFileSync(item.src, item.dest);
        console.log(`Copied -> ${path.basename(item.dest)}`);
    }
}

function wrapHtml(bodyHtml) {
    return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<style>
  @page { size: A4; margin: 20mm 18mm 20mm 25mm; }
  body { font-family: "Times New Roman", Times, serif; font-size: 13pt; line-height: 1.45; color: #111; }
  .header-table { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
  .header-table td { vertical-align: top; text-align: center; }
  .org { font-size: 11.5pt; text-transform: uppercase; }
  .org-bold { font-weight: bold; }
  .motto { font-size: 11.5pt; font-weight: bold; text-transform: uppercase; }
  .sub-motto { font-size: 11.5pt; font-weight: bold; border-bottom: 1px solid #111; display: inline-block; padding-bottom: 2px; }
  .title { text-align: center; font-size: 14.5pt; font-weight: bold; margin: 18px 0 6px; text-transform: uppercase; }
  .subtitle { text-align: center; font-size: 12.5pt; font-weight: bold; margin-bottom: 16px; }
  h3 { font-size: 13pt; margin: 12px 0 4px; }
  p { margin: 5px 0; text-align: justify; }
  table.data { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 11.5pt; }
  table.data th, table.data td { border: 1px solid #333; padding: 6px 8px; text-align: left; }
  table.data th { background: #f2f4f8; text-align: center; }
  .sig-row { display: flex; justify-content: space-between; margin-top: 28px; }
  .sig-box { width: 46%; text-align: center; position: relative; }
  .stamp {
    position: absolute; top: 28px; left: 50%; transform: translateX(-50%) rotate(-12deg);
    width: 110px; height: 110px; border: 3px double rgba(204, 24, 24, 0.82);
    border-radius: 50%; color: rgba(204, 24, 24, 0.82);
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    font-size: 8.5pt; font-weight: bold; text-align: center; line-height: 1.2;
    pointer-events: none;
  }
</style>
</head>
<body>${bodyHtml}</body>
</html>`;
}

function decisionHeader(docCode) {
    return `
    <table class="header-table">
      <tr>
        <td style="width:45%">
          <div class="org">TRƯỜNG ĐẠI HỌC THỦ DẦU MỘT</div>
          <div class="org org-bold">VIỆN CÔNG NGHỆ SỐ</div>
          <div style="margin-top:4px; font-size:11.5pt;">Số: ${docCode}</div>
        </td>
        <td style="width:55%">
          <div class="motto">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
          <div class="sub-motto">Độc lập - Tự do - Hạnh phúc</div>
          <div style="margin-top:6px; font-style:italic; font-size:11.5pt;">Bình Dương, ngày 22 tháng 12 năm 2026</div>
        </td>
      </tr>
    </table>`;
}

function signatureBlock(leftTitle, rightTitle, rightSigner, withStamp = true) {
    return `
    <div class="sig-row">
      <div class="sig-box">
        <div><strong>${leftTitle}</strong></div>
        <div style="font-style:italic; font-size:11pt;">(Đã đối chiếu hồ sơ)</div>
      </div>
      <div class="sig-box">
        <div><strong>${rightTitle}</strong></div>
        <div style="font-style:italic; font-size:11pt;">(Ký tên, đóng dấu)</div>
        ${withStamp ? `<div class="stamp">TRƯỜNG ĐH THỦ DẦU MỘT<br/>VIỆN CÔNG NGHỆ SỐ<br/>★ ĐÃ KÝ ★</div>` : ''}
        <div style="margin-top:78px; font-weight:bold;">${rightSigner}</div>
      </div>
    </div>`;
}

async function generatePdfs() {
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
    try {
        const docs = [
            {
                filename: 'BM01_DeCuong_2224802010927_TaGiaBao.pdf',
                html: wrapHtml(`
                  <table class="header-table">
                    <tr>
                      <td style="width:45%">
                        <div class="org">TRƯỜNG ĐẠI HỌC THỦ DẦU MỘT</div>
                        <div class="org org-bold">VIỆN CÔNG NGHỆ SỐ</div>
                      </td>
                      <td style="width:55%">
                        <div class="motto">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
                        <div class="sub-motto">Độc lập - Tự do - Hạnh phúc</div>
                      </td>
                    </tr>
                  </table>
                  <div class="title">ĐỀ CƯƠNG CHI TIẾT ĐỒ ÁN / KHÓA LUẬN TỐT NGHIỆP (BM01)</div>
                  <div class="subtitle">Học kỳ 2 - Năm học 2026-2027</div>
                  <p><strong>1. Thông tin sinh viên thực hiện:</strong></p>
                  <p>- Họ và tên: <strong>Tạ Gia Bảo</strong> — MSSV: <strong>2224802010927</strong> — Lớp: <strong>D22CNTT04</strong></p>
                  <p>- Ngành: Công nghệ thông tin — Khóa: 2022 - 2026</p>
                  <p>- Giảng viên hướng dẫn: <strong>ThS. Võ Quốc Lương</strong> (GV024)</p>
                  <p><strong>2. Tên đề tài:</strong> Xây dựng Hệ thống Quản lý Đồ án và Khóa luận Tốt nghiệp tích hợp AI cho Viện Công nghệ Số</p>
                  <h3>3. Lý do chọn đề tài & Mục tiêu</h3>
                  <p>Chuẩn hóa toàn bộ quy trình quản lý đồ án tốt nghiệp từ đăng ký đề tài, theo dõi tiến độ BM01–BM04, lập hội đồng bảo vệ và lưu chiểu trực tuyến, giúp giảm sai sót hành chính và nâng cao minh bạch dữ liệu.</p>
                  <h3>4. Phạm vi & Phương pháp thực hiện</h3>
                  <p>- Kiến trúc: React 19 SPA, Node.js Express, Prisma ORM, PostgreSQL (Supabase), lưu trữ tài liệu đám mây và mô hình AI hỗ trợ kiểm tra hồ sơ.</p>
                  <p>- Phương pháp: Phân tích nghiệp vụ thực tế Viện Công nghệ Số, thiết kế CSDL chuẩn hóa theo mô hình TopicRegistration, kiểm thử E2E đa vai trò.</p>
                  <h3>5. Kế hoạch thực hiện dự kiến (15 tuần)</h3>
                  <table class="data">
                    <tr><th>Tuần</th><th>Nội dung công việc</th><th>Kết quả dự kiến</th></tr>
                    <tr><td>1 - 3</td><td>Khảo sát nghiệp vụ, thiết kế CSDL & RBAC</td><td>Đặc tả yêu cầu & Schema Prisma</td></tr>
                    <tr><td>4 - 9</td><td>Xây dựng Backend API & Giao diện người dùng</td><td>Các phân hệ BM01–BM04, Hội đồng</td></tr>
                    <tr><td>10 - 13</td><td>Tích hợp lưu chiểu, xuất Excel & kiểm thử E2E</td><td>Báo cáo kiểm thử & bản chạy ổn định</td></tr>
                    <tr><td>14 - 15</td><td>Hoàn thiện báo cáo tốt nghiệp & slide bảo vệ</td><td>Hồ sơ bảo vệ hoàn chỉnh</td></tr>
                  </table>
                  ${signatureBlock('GIẢNG VIÊN HƯỚNG DẪN', 'SINH VIÊN THỰC HIỆN', 'Tạ Gia Bảo', false)}
                `),
            },
            {
                filename: 'QD_GiaoDeTai_Signed_RedStamp.pdf',
                html: wrapHtml(`
                  ${decisionHeader('101/QĐ-VCNS')}
                  <div class="title">QUYẾT ĐỊNH</div>
                  <div class="subtitle">Về việc giao đề tài Đồ án / Khóa luận tốt nghiệp</div>
                  <p><strong>TRƯỞNG VIỆN CÔNG NGHỆ SỐ</strong></p>
                  <p>Căn cứ Quy chế đào tạo đại học hiện hành của Trường Đại học Thủ Dầu Một; Căn cứ biên bản xét duyệt đề cương BM01 và đơn đăng ký BM02 đã được thông qua;</p>
                  <p><strong>Điều 1.</strong> Giao đề tài Đồ án tốt nghiệp cho sinh viên có tên trong danh sách dưới đây:</p>
                  <table class="data">
                    <tr><th>STT</th><th>MSSV</th><th>Họ và tên</th><th>Tên đề tài</th><th>GVHD</th></tr>
                    <tr><td>1</td><td>2224802010927</td><td>Tạ Gia Bảo</td><td>Xây dựng Hệ thống Quản lý Đồ án và Khóa luận Tốt nghiệp tích hợp AI</td><td>Võ Quốc Lương</td></tr>
                  </table>
                  <p><strong>Điều 2.</strong> Sinh viên và giảng viên hướng dẫn chịu trách nhiệm thực hiện đúng tiến độ BM03 và quy định học vụ.</p>
                  ${signatureBlock('THƯ KÝ VIỆN', 'KT. TRƯỞNG VIỆN', 'TS. Nguyễn Thị Hồng', true)}
                `),
            },
            {
                filename: 'QD_DuDieuKienBaoVe_Signed.pdf',
                html: wrapHtml(`
                  ${decisionHeader('201/QĐ-VCNS')}
                  <div class="title">QUYẾT ĐỊNH</div>
                  <div class="subtitle">Về việc công nhận danh sách sinh viên đủ điều kiện bảo vệ ĐATN</div>
                  <p><strong>Điều 1.</strong> Công nhận sinh viên đạt yêu cầu tiến độ BM03 và đánh giá trước bảo vệ BM04 được tham gia Hội đồng bảo vệ:</p>
                  <table class="data">
                    <tr><th>STT</th><th>MSSV</th><th>Họ và tên</th><th>Lớp</th><th>GVHD</th><th>Kết quả BM04</th></tr>
                    <tr><td>1</td><td>2224802010927</td><td>Tạ Gia Bảo</td><td>D22CNTT04</td><td>Võ Quốc Lương</td><td>Đủ điều kiện bảo vệ</td></tr>
                  </table>
                  ${signatureBlock('THƯ KÝ VIỆN', 'KT. TRƯỞNG VIỆN', 'TS. Nguyễn Thị Hồng', true)}
                `),
            },
            {
                filename: 'QD_ThanhLapHoiDong_Signed.pdf',
                html: wrapHtml(`
                  ${decisionHeader('202/QĐ-VCNS')}
                  <div class="title">QUYẾT ĐỊNH</div>
                  <div class="subtitle">Về việc thành lập Hội đồng chấm Đồ án / Khóa luận tốt nghiệp</div>
                  <p><strong>Điều 1.</strong> Thành lập các Hội đồng chấm bảo vệ Đồ án tốt nghiệp gồm các thành viên sau:</p>
                  <table class="data">
                    <tr><th>Hội đồng</th><th>Chủ tịch</th><th>Thư ký</th><th>Phản biện</th></tr>
                    <tr><td>Hội đồng Bảo vệ 1 - CNTT</td><td>TS. Hoàng Mạnh Hà</td><td>ThS. Lê Minh Tiến</td><td>ThS. Nguyễn Danh Minh Trí</td></tr>
                    <tr><td>Hội đồng Bảo vệ 2 - HTTT</td><td>TS. Dương Thị Kim Chi</td><td>ThS. Nguyễn Cao Hoài Phương</td><td>ThS. Nguyễn Kim Duy</td></tr>
                  </table>
                  ${signatureBlock('THƯ KÝ VIỆN', 'KT. TRƯỞNG VIỆN', 'TS. Nguyễn Thị Hồng', true)}
                `),
            },
            {
                filename: 'QD_CongNhanKetQua_Signed.pdf',
                html: wrapHtml(`
                  ${decisionHeader('203/QĐ-VCNS')}
                  <div class="title">QUYẾT ĐỊNH</div>
                  <div class="subtitle">Về việc công nhận kết quả bảo vệ Đồ án / Khóa luận tốt nghiệp</div>
                  <p><strong>Điều 1.</strong> Công nhận kết quả bảo vệ Đồ án tốt nghiệp của sinh viên theo biên bản chấm điểm của Hội đồng:</p>
                  <table class="data">
                    <tr><th>STT</th><th>MSSV</th><th>Họ và tên</th><th>Đề tài</th><th>Kết quả</th></tr>
                    <tr><td>1</td><td>2224802010927</td><td>Tạ Gia Bảo</td><td>Xây dựng Hệ thống Quản lý Đồ án và Khóa luận Tốt nghiệp tích hợp AI</td><td>ĐẠT</td></tr>
                  </table>
                  ${signatureBlock('THƯ KÝ VIỆN', 'KT. TRƯỞNG VIỆN', 'TS. Nguyễn Thị Hồng', true)}
                `),
            },
        ];

        const page = await browser.newPage();
        for (const doc of docs) {
            await page.setContent(doc.html, { waitUntil: 'load' });
            const outPath = path.join(PACK_DIR, doc.filename);
            await page.pdf({ path: outPath, format: 'A4', printBackground: true });
            console.log(`Generated PDF -> ${doc.filename}`);
        }
    } finally {
        await browser.close();
    }
}

async function main() {
    ensureDir(PACK_DIR);
    copyRealFiles();
    await generatePdfs();
    console.log('--- E2E Pack Ready ---');
}

main().catch((err) => {
    console.error('Generate pack failed:', err);
    process.exit(1);
});

