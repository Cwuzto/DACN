const {
    slugifyVietnamese,
    mapDocumentTypeSlug,
    extractAcademicYear,
    extractSemesterSlug,
    buildAcademicStoragePath,
} = require('../../src/utils/storagePathBuilder');

describe('storagePathBuilder', () => {
    describe('slugifyVietnamese', () => {
        test('converts Vietnamese text with diacritics and đ/Đ to clean lowercase ASCII slug', () => {
            expect(slugifyVietnamese('Đặng Minh Quân')).toBe('dang-minh-quan');
            expect(slugifyVietnamese('Nguyễn Thị Ánh')).toBe('nguyen-thi-anh');
            expect(slugifyVietnamese('Đồ án tốt nghiệp (2026 - 2027)!@#')).toBe('do-an-tot-nghiep-2026-2027');
        });

        test('collapses consecutive hyphens and enforces maxLength safely', () => {
            expect(slugifyVietnamese('  ---Viện   Công   Nghệ   Số---  ')).toBe('vien-cong-nghe-so');
            expect(slugifyVietnamese('mot-chuoi-rat-dai-de-kiem-tra-cat-gon', { maxLength: 15 })).toBe('mot-chuoi-rat-d');
            expect(slugifyVietnamese('')).toBe('');
            expect(slugifyVietnamese(null)).toBe('');
        });
    });

    describe('mapDocumentTypeSlug', () => {
        test('maps standard academic document types to readable Vietnamese slugs', () => {
            expect(mapDocumentTypeSlug('BM01')).toBe('de-cuong-de-tai-datn');
            expect(mapDocumentTypeSlug('BM02')).toBe('don-dang-ky-de-tai-datn');
            expect(mapDocumentTypeSlug('BM02A')).toBe('phieu-de-nghi-dieu-chinh-ten-de-tai');
            expect(mapDocumentTypeSlug('BM02_A')).toBe('phieu-de-nghi-dieu-chinh-ten-de-tai');
            expect(mapDocumentTypeSlug('BM03')).toBe('phieu-theo-doi-tien-do');
            expect(mapDocumentTypeSlug('BM04')).toBe('phieu-nhan-xet');
            expect(mapDocumentTypeSlug('BM05')).toBe('bien-ban-bao-ve');
            expect(mapDocumentTypeSlug('REPORT_PDF')).toBe('bao-cao-pdf');
            expect(mapDocumentTypeSlug('REPORT_WORD')).toBe('bao-cao-word');
            expect(mapDocumentTypeSlug('SLIDE_PPTX')).toBe('slide-thuyet-trinh');
            expect(mapDocumentTypeSlug('DEMO_VIDEO')).toBe('video-demo');
        });

        test('falls back cleanly for unknown or empty documentType', () => {
            expect(mapDocumentTypeSlug('Tài liệu bổ sung')).toBe('tai-lieu-bo-sung');
            expect(mapDocumentTypeSlug('')).toBe('tai-lieu');
            expect(mapDocumentTypeSlug(null)).toBe('tai-lieu');
        });
    });

    describe('extractAcademicYear', () => {
        test('extracts academic year from academicYear, name, code, startDate, or current year fallback', () => {
            expect(extractAcademicYear({ academicYear: '2026-2027' })).toBe('2026-2027');
            expect(extractAcademicYear({ name: 'Học kỳ 1 năm học 2026 – 2027' })).toBe('2026-2027');
            expect(extractAcademicYear({ code: 'HK1-2025-2026' })).toBe('2025-2026');
            expect(extractAcademicYear({ startDate: '2027-02-01T00:00:00Z' })).toBe('2027');
            expect(extractAcademicYear(null, new Date('2026-09-01T00:00:00Z'))).toBe('2026');
        });
    });

    describe('extractSemesterSlug', () => {
        test('normalizes HK1, HK2, HK-HE, numeric, custom code, and missing semester', () => {
            expect(extractSemesterSlug({ code: 'HK1-2026-2027', name: 'Học kỳ 1' })).toBe('hk1');
            expect(extractSemesterSlug({ name: 'Học kỳ 2 năm học 2026-2027' })).toBe('hk2');
            expect(extractSemesterSlug({ code: 'HK_HE_2026', name: 'Học kỳ hè 2026' })).toBe('hk-he');
            expect(extractSemesterSlug(1)).toBe('hk1');
            expect(extractSemesterSlug({ code: 'DOT-DAC-BIET' })).toBe('dot-dac-biet');
            expect(extractSemesterSlug(null)).toBe('hk-chung');
        });
    });

    describe('buildAcademicStoragePath', () => {
        test('builds full standardized folder tree and searchable filename for Vietnamese student', () => {
            const fixedNow = new Date('2026-10-15T08:30:45Z');
            const result = buildAcademicStoragePath({
                semester: {
                    code: 'HK1-2026-2027',
                    name: 'Học kỳ 1 năm học 2026-2027',
                    startDate: '2026-09-01T00:00:00Z',
                },
                projectCatalogCode: 'DATN',
                studentCode: '2224802010001',
                studentName: 'Đặng Minh Quân',
                documentType: 'BM01',
                extension: '.PDF',
                now: fixedNow,
                uniqueSuffix: 'a1b2c3',
            });

            expect(result.fileName).toBe(
                '2224802010001_dang-minh-quan_de-cuong-de-tai-datn_20261015-083045_a1b2c3.pdf'
            );
            expect(result.objectKey).toBe(
                'vien-cong-nghe-so/2026-2027/hk1/datn/2224802010001-dang-minh-quan/de-cuong-de-tai-datn/2224802010001_dang-minh-quan_de-cuong-de-tai-datn_20261015-083045_a1b2c3.pdf'
            );
        });

        test('handles student with Vietnamese accents Nguyễn Thị Ánh and KLTN catalog', () => {
            const fixedNow = new Date('2026-11-20T14:05:09Z');
            const result = buildAcademicStoragePath({
                semester: { name: 'Học kỳ 2 (2026-2027)' },
                projectCatalogCode: 'KLTN',
                studentCode: '2224802010099',
                studentName: 'Nguyễn Thị Ánh',
                documentType: 'REPORT_PDF',
                extension: 'pdf',
                now: fixedNow,
                uniqueSuffix: 'ff00aa',
            });

            expect(result.objectKey).toBe(
                'vien-cong-nghe-so/2026-2027/hk2/kltn/2224802010099-nguyen-thi-anh/bao-cao-pdf/2224802010099_nguyen-thi-anh_bao-cao-pdf_20261120-140509_ff00aa.pdf'
            );
        });

        test('falls back safely when semester, projectCatalogCode, studentCode, and studentName are missing', () => {
            const fixedNow = new Date('2026-08-01T00:00:00Z');
            const result = buildAcademicStoragePath({
                ownerUserId: 42,
                documentType: 'BM03',
                extension: 'pdf',
                now: fixedNow,
                uniqueSuffix: '123456',
            });

            expect(result.objectKey).toBe(
                'vien-cong-nghe-so/2026/hk-chung/datn/user-42/phieu-theo-doi-tien-do/user-42_phieu-theo-doi-tien-do_20260801-000000_123456.pdf'
            );
            expect(result.objectKey).toMatch(/^[a-z0-9/._-]+$/);
        });
    });
});

