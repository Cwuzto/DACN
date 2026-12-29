const prisma = require('../config/database');
const { createExcelBuffer } = require('../utils/excelHelper');
const {
    ExcelJS,
    buildStyledSheet,
    sendWorkbookAsResponse,
} = require('../utils/excelExport');
const {
    resolveReportReadScope,
    buildRegistrationDepartmentWhere,
    matchesReportDepartment,
} = require('../auth/reportReadScope');

const requireReportScope = async (req, res) => {
    const scope = await resolveReportReadScope({ actor: req.user, db: prisma });
    if (!scope) {
        res.status(403).json({
            success: false,
            error: 'REPORT_SCOPE_FORBIDDEN',
            message: 'Không xác định được phạm vi xem báo cáo học vụ hợp lệ.',
        });
        return null;
    }
    return scope;
};

const PUBLISHED_TYPES = new Set(['INITIAL', 'SUPPLEMENTARY', 'CORRECTION']);

/**
 * Tìm bản ghi công bố kết quả bảo vệ hợp lệ của đăng ký
 */
const getPublishedPublicationItem = (reg) => {
    const items = reg?.resultPublicationItems;
    if (!Array.isArray(items) || items.length === 0) return null;
    return (
        items.find((item) => {
            const pub = item?.publication;
            if (!pub || !PUBLISHED_TYPES.has(pub.type)) return false;
            return !reg.semesterId || !pub.semesterId || reg.semesterId === pub.semesterId;
        }) || null
    );
};

/**
 * Helper trích xuất điểm số BM05 chính thức của sinh viên đã được công bố.
 * Chỉ dùng snapshot của bản công bố (`ResultPublicationItem.finalScoreSnapshot`),
 * không fallback sang `defenseResult` hay BM04 và không làm lộ điểm chưa công bố.
 */
const getOfficialPublishedScore = (reg) => {
    const publishedItem = getPublishedPublicationItem(reg);
    if (!publishedItem) return null;

    if (
        publishedItem.finalScoreSnapshot !== undefined &&
        publishedItem.finalScoreSnapshot !== null &&
        publishedItem.finalScoreSnapshot !== '' &&
        Number.isFinite(Number(publishedItem.finalScoreSnapshot))
    ) {
        return Number(publishedItem.finalScoreSnapshot);
    }
    return null;
};

/**
 * Helper trích xuất trạng thái nhận xét định tính BM04 của GVHD
 */
const getBm04QualitativeLabel = (reg) => {
    const bm04 = reg?.bm04Evaluation;
    if (!bm04) return 'Chưa đánh giá';
    if (bm04.conclusion === 'AGREED_FOR_DEFENSE') return 'Đồng ý cho bảo vệ';
    if (bm04.conclusion === 'NOT_AGREED_FOR_DEFENSE') return 'Không đồng ý bảo vệ';
    if (bm04.status === 'SIGNED_APPROVED') return 'Đã ký nhận xét';
    return 'Đã lập nhận xét';
};

/**
 * Tìm học kỳ mục tiêu
 */
const resolveTargetSemester = async (semesterId) => {
    if (semesterId) {
        const id = parseInt(semesterId, 10);
        if (Number.isInteger(id)) {
            const sem = await prisma.semester.findUnique({ where: { id } });
            if (sem) return sem;
        }
    }

    const now = new Date();
    const activeSem = await prisma.semester.findFirst({
        where: {
            OR: [
                { status: 'ONGOING' },
                { startDate: { lte: now }, endDate: { gte: now } },
            ],
        },
        orderBy: { startDate: 'desc' },
    });

    if (activeSem) return activeSem;

    return await prisma.semester.findFirst({
        orderBy: { endDate: 'desc' },
    });
};

const BM01_PASSED_SET = new Set([
    'BM01_PASSED',
    'BM02_OPEN',
    'BM02_SUBMITTED',
    'BM02_NEEDS_REVISION',
    'BM02_REVISION_REQUIRED',
    'BM02_RESUBMITTED',
    'BM02_APPROVED',
    'BM02_EXCEPTION_REVIEW',
    'DECISION_ISSUED',
    'IN_PROGRESS',
    'IN_PROGRESS_BM03',
    'BM03_SIGNATURE_PENDING',
    'CHECKPOINT_SIGNATURE_APPEAL_OPEN',
    'CHECKPOINT_SIGNATURE_APPEAL_SUBMITTED',
    'CHECKPOINT_SIGNATURE_APPEAL_REVIEW',
    'SIGNATURE_APPEAL_RESOLVED',
    'BM03_PASSED',
    'BM04_REVIEW',
    'DEFENSE_READY',
    'DEFENSE_ELIGIBLE',
    'ELIGIBLE_BY_INSTITUTE',
    'AWAITING_SCORES',
    'AWAITING_FINAL_APPROVAL',
    'DEFENSE_PASSED',
    'PENDING_INSTITUTE_SIGNATURE',
    'ARCHIVE_INCOMPLETE',
    'ARCHIVE_REJECTED',
    'SUBMITTED',
    'DEFENDED',
    'COMPLETED',
]);

const DECISION_ISSUED_SET = new Set([
    'DECISION_ISSUED',
    'IN_PROGRESS',
    'IN_PROGRESS_BM03',
    'BM03_SIGNATURE_PENDING',
    'CHECKPOINT_SIGNATURE_APPEAL_OPEN',
    'CHECKPOINT_SIGNATURE_APPEAL_SUBMITTED',
    'CHECKPOINT_SIGNATURE_APPEAL_REVIEW',
    'SIGNATURE_APPEAL_RESOLVED',
    'BM03_PASSED',
    'BM04_REVIEW',
    'DEFENSE_READY',
    'DEFENSE_ELIGIBLE',
    'ELIGIBLE_BY_INSTITUTE',
    'AWAITING_SCORES',
    'AWAITING_FINAL_APPROVAL',
    'DEFENSE_PASSED',
    'PENDING_INSTITUTE_SIGNATURE',
    'ARCHIVE_INCOMPLETE',
    'ARCHIVE_REJECTED',
    'SUBMITTED',
    'DEFENDED',
    'COMPLETED',
]);

const BM03_PASSED_SET = new Set([
    'BM03_PASSED',
    'BM04_REVIEW',
    'DEFENSE_READY',
    'DEFENSE_ELIGIBLE',
    'ELIGIBLE_BY_INSTITUTE',
    'AWAITING_SCORES',
    'AWAITING_FINAL_APPROVAL',
    'DEFENSE_PASSED',
    'PENDING_INSTITUTE_SIGNATURE',
    'ARCHIVE_INCOMPLETE',
    'ARCHIVE_REJECTED',
    'SUBMITTED',
    'DEFENDED',
    'COMPLETED',
]);

const DEFENSE_READY_SET = new Set([
    'DEFENSE_READY',
    'DEFENSE_ELIGIBLE',
    'ELIGIBLE_BY_INSTITUTE',
    'AWAITING_SCORES',
    'AWAITING_FINAL_APPROVAL',
    'DEFENSE_PASSED',
    'PENDING_INSTITUTE_SIGNATURE',
    'ARCHIVE_INCOMPLETE',
    'ARCHIVE_REJECTED',
    'SUBMITTED',
    'DEFENDED',
    'COMPLETED',
]);

const COMPLETED_SET = new Set(['COMPLETED']);

/**
 * GET /api/reports/overview
 */
const getOverviewReport = async (req, res, next) => {
    try {
        const scope = await requireReportScope(req, res);
        if (!scope) return;

        const { semesterId, major } = req.query;
        const targetSemester = await resolveTargetSemester(semesterId);

        if (!targetSemester) {
            return res.status(200).json({
                success: true,
                data: {
                    semester: null,
                    kpis: {
                        totalStudents: 0,
                        completedCount: 0,
                        completionRate: 0,
                        averageScore: 0,
                        maxScore: 0,
                        minScore: 0,
                    },
                    gradeDistribution: [],
                    funnel: [],
                    majors: [],
                },
            });
        }

        const where = {
            semesterId: targetSemester.id,
            ...(!scope.global ? buildRegistrationDepartmentWhere(scope.departments) : {}),
        };

        let registrations = await prisma.topicRegistration.findMany({
            where,
            include: {
                student: { include: { studentProfile: true } },
                topic: { include: { mentor: true } },
                bm04Evaluation: true,
                defenseResult: true,
                resultPublicationItems: {
                    include: {
                        publication: { select: { id: true, semesterId: true, type: true, publishedAt: true } },
                    },
                    orderBy: { createdAt: 'desc' },
                },
            },
        });

        if (!scope.global) {
            registrations = registrations.filter((reg) => matchesReportDepartment(reg, scope.departments));
        }

        // Lọc chuyên ngành nếu có
        if (major && String(major).trim() !== '') {
            const cleanMajor = String(major).trim().toLowerCase();
            registrations = registrations.filter((reg) => {
                const regMajor = (reg.student?.studentProfile?.major || reg.topic?.targetMajor || '').toLowerCase();
                return regMajor.includes(cleanMajor);
            });
        }

        const totalStudents = registrations.length;
        const completedCount = registrations.filter((r) => COMPLETED_SET.has(r.status)).length;
        const completionRate = totalStudents > 0
            ? Math.round((completedCount / totalStudents) * 1000) / 10
            : 0;

        // Phổ điểm và điểm trung bình
        const scoredList = registrations
            .map((r) => getOfficialPublishedScore(r))
            .filter((score) => score !== null);

        const averageScore = scoredList.length > 0
            ? Math.round((scoredList.reduce((sum, s) => sum + s, 0) / scoredList.length) * 100) / 100
            : 0;
        const maxScore = scoredList.length > 0 ? Math.max(...scoredList) : 0;
        const minScore = scoredList.length > 0 ? Math.min(...scoredList) : 0;

        let excellentCount = 0;
        let goodCount = 0;
        let fairCount = 0;
        let averageGradeCount = 0;
        let failedCount = 0;
        let ungradedCount = 0;

        for (const reg of registrations) {
            const score = getOfficialPublishedScore(reg);
            if (score !== null) {
                if (score >= 8.5) excellentCount++;
                else if (score >= 7.0) goodCount++;
                else if (score >= 5.5) fairCount++;
                else if (score >= 4.0) averageGradeCount++;
                else failedCount++;
            } else {
                ungradedCount++;
            }
        }

        const gradeDistribution = [
            {
                grade: 'EXCELLENT',
                label: 'Xuất sắc (8.5 - 10)',
                count: excellentCount,
                percent: totalStudents > 0 ? Math.round((excellentCount / totalStudents) * 1000) / 10 : 0,
                color: '#10B981',
            },
            {
                grade: 'GOOD',
                label: 'Giỏi (7.0 - 8.4)',
                count: goodCount,
                percent: totalStudents > 0 ? Math.round((goodCount / totalStudents) * 1000) / 10 : 0,
                color: '#0F766E',
            },
            {
                grade: 'FAIR',
                label: 'Khá (5.5 - 6.9)',
                count: fairCount,
                percent: totalStudents > 0 ? Math.round((fairCount / totalStudents) * 1000) / 10 : 0,
                color: '#F59E0B',
            },
            {
                grade: 'AVERAGE',
                label: 'Trung bình (4.0 - 5.4)',
                count: averageGradeCount,
                percent: totalStudents > 0 ? Math.round((averageGradeCount / totalStudents) * 1000) / 10 : 0,
                color: '#64748B',
            },
            {
                grade: 'FAILED',
                label: 'Chưa đạt (< 4.0)',
                count: failedCount,
                percent: totalStudents > 0 ? Math.round((failedCount / totalStudents) * 1000) / 10 : 0,
                color: '#EF4444',
            },
            {
                grade: 'UNGRADED',
                label: 'Chưa có kết quả',
                count: ungradedCount,
                percent: totalStudents > 0 ? Math.round((ungradedCount / totalStudents) * 1000) / 10 : 0,
                color: '#94A3B8',
            },
        ];

        // Phễu tiến độ học vụ 6 mốc
        const bm01PassedCount = registrations.filter((r) => BM01_PASSED_SET.has(r.status)).length;
        const decisionIssuedCount = registrations.filter((r) => DECISION_ISSUED_SET.has(r.status) || Boolean(r.decisionNumber)).length;
        const bm03PassedCount = registrations.filter((r) => BM03_PASSED_SET.has(r.status)).length;
        const defenseReadyCount = registrations.filter((r) => DEFENSE_READY_SET.has(r.status)).length;
        const finalCompletedCount = completedCount;

        const funnel = [
            {
                step: 'ENROLLED',
                label: 'Đăng ký đề tài',
                count: totalStudents,
                rate: totalStudents > 0 ? 100 : 0,
            },
            {
                step: 'BM01_PASSED',
                label: 'Đề cương Đạt',
                count: bm01PassedCount,
                rate: totalStudents > 0 ? Math.round((bm01PassedCount / totalStudents) * 1000) / 10 : 0,
            },
            {
                step: 'DECISION_ISSUED',
                label: 'Giao đề tài chính thức',
                count: decisionIssuedCount,
                rate: totalStudents > 0 ? Math.round((decisionIssuedCount / totalStudents) * 1000) / 10 : 0,
            },
            {
                step: 'BM03_PASSED',
                label: 'Hoàn thành tiến độ BM03',
                count: bm03PassedCount,
                rate: totalStudents > 0 ? Math.round((bm03PassedCount / totalStudents) * 1000) / 10 : 0,
            },
            {
                step: 'DEFENSE_READY',
                label: 'Đủ điều kiện bảo vệ',
                count: defenseReadyCount,
                rate: totalStudents > 0 ? Math.round((defenseReadyCount / totalStudents) * 1000) / 10 : 0,
            },
            {
                step: 'COMPLETED',
                label: 'Bảo vệ & Lưu chiểu thành công',
                count: finalCompletedCount,
                rate: totalStudents > 0 ? Math.round((finalCompletedCount / totalStudents) * 1000) / 10 : 0,
            },
        ];

        // So sánh theo Chuyên ngành
        const majorMap = new Map();
        for (const reg of registrations) {
            const m = reg.student?.studentProfile?.major || reg.topic?.targetMajor || 'Khác';
            if (!majorMap.has(m)) {
                majorMap.set(m, { major: m, studentCount: 0, completedCount: 0, scores: [] });
            }
            const item = majorMap.get(m);
            item.studentCount++;
            if (COMPLETED_SET.has(reg.status)) {
                item.completedCount++;
            }
            const s = getOfficialPublishedScore(reg);
            if (s !== null) {
                item.scores.push(s);
            }
        }

        const majors = Array.from(majorMap.values()).map((item) => ({
            major: item.major,
            studentCount: item.studentCount,
            completedCount: item.completedCount,
            avgScore: item.scores.length > 0
                ? Math.round((item.scores.reduce((a, b) => a + b, 0) / item.scores.length) * 100) / 100
                : 0,
        })).sort((a, b) => b.studentCount - a.studentCount);

        return res.status(200).json({
            success: true,
            data: {
                semester: {
                    id: targetSemester.id,
                    name: targetSemester.name,
                    code: targetSemester.code,
                },
                kpis: {
                    totalStudents,
                    completedCount,
                    completionRate,
                    averageScore,
                    maxScore,
                    minScore,
                },
                gradeDistribution,
                funnel,
                majors,
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Helper tính toán dữ liệu tải giảng viên dùng chung cho JSON API và Excel export
 */
const computeLecturerWorkloadData = async (scope, semesterId) => {
    const targetSemester = await resolveTargetSemester(semesterId);
    if (!targetSemester) {
        return { targetSemester: null, lecturers: [] };
    }

    const where = {
        semesterId: targetSemester.id,
        ...(!scope.global ? buildRegistrationDepartmentWhere(scope.departments) : {}),
    };

    let registrations = await prisma.topicRegistration.findMany({
        where,
        include: {
            topic: { include: { mentor: true } },
            bm04Evaluation: true,
            defenseResult: true,
            resultPublicationItems: {
                include: {
                    publication: { select: { id: true, semesterId: true, type: true, publishedAt: true } },
                },
                orderBy: { createdAt: 'desc' },
            },
        },
    });

    if (!scope.global) {
        registrations = registrations.filter((reg) => matchesReportDepartment(reg, scope.departments));
    }

    const lecturerMap = new Map();

    for (const reg of registrations) {
        const mentor = reg.topic?.mentor;
        if (!mentor || !mentor.id) continue;

        if (!lecturerMap.has(mentor.id)) {
            lecturerMap.set(mentor.id, {
                lecturerId: mentor.id,
                code: mentor.code || '',
                academicTitle: mentor.academicTitle || '',
                fullName: mentor.fullName || '',
                email: mentor.email || '',
                department: mentor.department || 'N/A',
                maxStudents: mentor.maxStudents || 10,
                assignedCount: 0,
                completedCount: 0,
                bm04ReviewedCount: 0,
                bm04AgreedCount: 0,
                bm04NotAgreedCount: 0,
                councilScores: [],
            });
        }

        const item = lecturerMap.get(mentor.id);
        item.assignedCount++;
        if (COMPLETED_SET.has(reg.status)) {
            item.completedCount++;
        }

        if (reg.bm04Evaluation) {
            item.bm04ReviewedCount++;
            if (reg.bm04Evaluation.conclusion === 'AGREED_FOR_DEFENSE') {
                item.bm04AgreedCount++;
            } else if (reg.bm04Evaluation.conclusion === 'NOT_AGREED_FOR_DEFENSE') {
                item.bm04NotAgreedCount++;
            }
        }

        const cScore = getOfficialPublishedScore(reg);
        if (cScore !== null) {
            item.councilScores.push(cScore);
        }
    }

    const lecturers = Array.from(lecturerMap.values()).map((item) => {
        const completionRate = item.assignedCount > 0
            ? Math.round((item.completedCount / item.assignedCount) * 1000) / 10
            : 0;

        const avgCouncilScore = item.councilScores.length > 0
            ? Math.round((item.councilScores.reduce((a, b) => a + b, 0) / item.councilScores.length) * 100) / 100
            : null;

        return {
            lecturerId: item.lecturerId,
            code: item.code,
            academicTitle: item.academicTitle,
            fullName: item.fullName,
            email: item.email,
            department: item.department,
            maxStudents: item.maxStudents,
            assignedCount: item.assignedCount,
            completedCount: item.completedCount,
            completionRate,
            bm04ReviewedCount: item.bm04ReviewedCount,
            bm04AgreedCount: item.bm04AgreedCount,
            bm04NotAgreedCount: item.bm04NotAgreedCount,
            avgCouncilScore,
        };
    }).sort((a, b) => b.assignedCount - a.assignedCount || a.fullName.localeCompare(b.fullName));

    return { targetSemester, lecturers };
};

/**
 * GET /api/reports/lecturer-workload
 */
const getLecturerWorkloadReport = async (req, res, next) => {
    try {
        const scope = await requireReportScope(req, res);
        if (!scope) return;

        const { semesterId } = req.query;
        const { lecturers } = await computeLecturerWorkloadData(scope, semesterId);

        return res.status(200).json({ success: true, data: lecturers });
    } catch (error) {
        next(error);
    }
};

/**
 * GET /api/reports/export-excel
 */
const exportAcademicSummaryExcel = async (req, res, next) => {
    try {
        const scope = await requireReportScope(req, res);
        if (!scope) return;

        const { semesterId, major } = req.query;
        const targetSemester = await resolveTargetSemester(semesterId);

        if (!targetSemester) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy học kỳ yêu cầu.' });
        }

        const where = {
            semesterId: targetSemester.id,
            ...(!scope.global ? buildRegistrationDepartmentWhere(scope.departments) : {}),
        };

        let registrations = await prisma.topicRegistration.findMany({
            where,
            include: {
                student: { include: { studentProfile: true } },
                topic: { include: { mentor: true } },
                bm04Evaluation: true,
                defenseResult: true,
                resultPublicationItems: {
                    include: {
                        publication: { select: { id: true, semesterId: true, type: true, publishedAt: true } },
                    },
                    orderBy: { createdAt: 'desc' },
                },
            },
        });

        if (!scope.global) {
            registrations = registrations.filter((reg) => matchesReportDepartment(reg, scope.departments));
        }

        if (major && String(major).trim() !== '') {
            const cleanMajor = String(major).trim().toLowerCase();
            registrations = registrations.filter((reg) => {
                const regMajor = (reg.student?.studentProfile?.major || reg.topic?.targetMajor || '').toLowerCase();
                return regMajor.includes(cleanMajor);
            });
        }

        const rows = registrations.map((reg, index) => {
            const bm04StatusLabel = getBm04QualitativeLabel(reg);
            const councilScore = getOfficialPublishedScore(reg);
            const finalScore = councilScore;

            let gradeLabel = 'Chưa có điểm';
            if (finalScore !== null) {
                if (finalScore >= 8.5) gradeLabel = 'Xuất sắc';
                else if (finalScore >= 7.0) gradeLabel = 'Giỏi';
                else if (finalScore >= 5.5) gradeLabel = 'Khá';
                else if (finalScore >= 4.0) gradeLabel = 'Trung bình';
                else gradeLabel = 'Chưa đạt';
            }

            return {
                'STT': index + 1,
                'Mã SV': reg.student?.code || '',
                'Họ và tên': reg.student?.fullName || '',
                'Chuyên ngành': reg.student?.studentProfile?.major || reg.topic?.targetMajor || '',
                'Tên đề tài': reg.adjustedTitle || reg.bm01ApprovedTitleSnapshot || reg.topic?.title || '',
                'GVHD': reg.topic?.mentor?.fullName || '',
                'Đánh giá BM04': bm04StatusLabel,
                'Điểm Hội đồng (BM05)': councilScore !== null ? councilScore : '',
                'Điểm Tổng kết': finalScore !== null ? finalScore : '',
                'Xếp loại': gradeLabel,
                'Trạng thái': reg.status || '',
            };
        });

        const colWidths = [
            { wch: 6 },
            { wch: 14 },
            { wch: 24 },
            { wch: 22 },
            { wch: 36 },
            { wch: 24 },
            { wch: 22 },
            { wch: 16 },
            { wch: 16 },
            { wch: 14 },
            { wch: 18 },
        ];

        const defaultHeaders = [
            'STT',
            'Mã SV',
            'Họ và tên',
            'Chuyên ngành',
            'Tên đề tài',
            'GVHD',
            'Đánh giá BM04',
            'Điểm Hội đồng (BM05)',
            'Điểm Tổng kết',
            'Xếp loại',
            'Trạng thái',
        ];

        const buffer = createExcelBuffer('KetQuaTotNghiep', rows, colWidths, defaultHeaders);

        const semesterCode = targetSemester.code || targetSemester.name || 'HocKy';
        const rawFilename = `Bang_Tong_Hop_Ket_Qua_Tot_Nghiep_${semesterCode}.xlsx`;
        const safeAscii = rawFilename.replace(/[^a-zA-Z0-9._-]/g, '_');
        const utf8Filename = encodeURIComponent(rawFilename);

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="${safeAscii}"; filename*=UTF-8''${utf8Filename}`);
        return res.send(buffer);
    } catch (error) {
        next(error);
    }
};

const ACADEMIC_TITLE_PREFIX = {
    TIEN_SI: 'TS.',
    THAC_SI: 'ThS.',
    PHO_GIAO_SU: 'PGS.TS.',
    GIAO_SU: 'GS.TS.',
};

const formatLecturerTitleName = (user) => {
    if (!user) return '';
    const rawName = String(user.fullName || '').trim();
    const prefix = ACADEMIC_TITLE_PREFIX[user.academicTitle];
    if (!prefix || !rawName) return rawName;
    if (rawName.startsWith(prefix)) return rawName;
    return `${prefix} ${rawName}`;
};

const formatShiftLabel = (shift) => {
    if (shift === 'MORNING') return 'Sáng';
    if (shift === 'AFTERNOON') return 'Chiều';
    return shift || '';
};

const resolveGradeLabel = (score) => {
    if (score === null || score === undefined || !Number.isFinite(Number(score))) return 'Chưa có';
    const val = Number(score);
    if (val >= 8.5) return 'Xuất sắc';
    if (val >= 7.0) return 'Giỏi';
    if (val >= 5.5) return 'Khá';
    if (val >= 4.0) return 'Trung bình';
    return 'Chưa đạt';
};

/**
 * GET /api/reports/export-lecturer-workload-excel
 */
const exportLecturerWorkloadExcel = async (req, res, next) => {
    try {
        const scope = await requireReportScope(req, res);
        if (!scope) return;

        const { semesterId } = req.query;
        const { targetSemester, lecturers } = await computeLecturerWorkloadData(scope, semesterId);

        if (!targetSemester) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy học kỳ yêu cầu.' });
        }

        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'DACN System';
        workbook.created = new Date();

        const columns = [
            { header: 'STT', key: 'stt', width: 8 },
            { header: 'Mã GV', key: 'code', width: 14 },
            { header: 'Học vị & Họ tên', key: 'fullName', width: 28 },
            { header: 'Khoa/Bộ môn', key: 'department', width: 22 },
            { header: 'Đang hướng dẫn', key: 'assignedCount', width: 16 },
            { header: 'Hạn mức', key: 'maxStudents', width: 12 },
            { header: 'Tỷ lệ tải (%)', key: 'loadRate', width: 14 },
            { header: 'BM04 Đồng ý', key: 'bm04AgreedCount', width: 14 },
            { header: 'BM04 Không đồng ý', key: 'bm04NotAgreedCount', width: 18 },
            { header: 'Hoàn tất lưu chiểu', key: 'completedCount', width: 18 },
            { header: 'Điểm TB bảo vệ', key: 'avgCouncilScore', width: 16 },
            { header: 'Cảnh báo', key: 'warning', width: 24 },
        ];

        const rows = lecturers.map((item, idx) => {
            const quota = item.maxStudents || 10;
            const loadRate = quota > 0 ? Math.round((item.assignedCount / quota) * 1000) / 10 : 0;
            let warning = 'Bình thường';
            if (item.assignedCount > quota) warning = 'Vượt hạn mức hướng dẫn';
            else if (item.assignedCount === quota) warning = 'Đã đủ hạn mức';

            return {
                stt: idx + 1,
                code: item.code || '',
                fullName: formatLecturerTitleName(item),
                department: item.department || '',
                assignedCount: item.assignedCount,
                maxStudents: quota,
                loadRate,
                bm04AgreedCount: item.bm04AgreedCount,
                bm04NotAgreedCount: item.bm04NotAgreedCount,
                completedCount: item.completedCount,
                avgCouncilScore: item.avgCouncilScore !== null ? item.avgCouncilScore : '',
                warning,
            };
        });

        buildStyledSheet(workbook, 'TaiGiangVien', columns, rows);
        const semCode = targetSemester.code || targetSemester.name || 'HocKy';
        return sendWorkbookAsResponse(res, workbook, `Tai_Giang_Vien_${semCode}.xlsx`);
    } catch (error) {
        return next(error);
    }
};

/**
 * GET /api/reports/export-councils-excel
 */
const exportCouncilsExcel = async (req, res, next) => {
    try {
        const scope = await requireReportScope(req, res);
        if (!scope) return;

        const { semesterId, councilType, councilId } = req.query;
        const parsedCouncilId = councilId ? Number.parseInt(councilId, 10) : null;
        const targetSemester = parsedCouncilId ? null : await resolveTargetSemester(semesterId);

        if (!parsedCouncilId && !targetSemester) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy học kỳ yêu cầu.' });
        }

        const where = {
            deletedAt: null,
            ...(parsedCouncilId ? { id: parsedCouncilId } : { semesterId: targetSemester.id }),
            ...(councilType && councilType !== 'ALL' ? { councilType } : {}),
        };

        const councils = await prisma.council.findMany({
            where,
            include: {
                semester: true,
                members: {
                    where: { isActive: true },
                    include: { lecturer: true },
                },
                registrations: {
                    include: {
                        student: true,
                        topic: { include: { mentor: true } },
                    },
                },
                outlineRegistrations: {
                    include: {
                        student: true,
                        topic: { include: { mentor: true } },
                    },
                },
                defenseRegistrations: {
                    include: {
                        student: true,
                        topic: { include: { mentor: true } },
                    },
                },
            },
            orderBy: [{ councilType: 'asc' }, { name: 'asc' }],
        });

        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'DACN System';
        workbook.created = new Date();

        const councilColumns = [
            { header: 'STT', key: 'stt', width: 8 },
            { header: 'Mã/Tên Hội đồng', key: 'name', width: 28 },
            { header: 'Loại HĐ', key: 'councilType', width: 18 },
            { header: 'Học kỳ', key: 'semester', width: 18 },
            { header: 'Ngày họp/bảo vệ', key: 'defenseDate', width: 18 },
            { header: 'Phòng/Địa điểm', key: 'location', width: 18 },
            { header: 'Chủ tịch', key: 'chairman', width: 24 },
            { header: 'Thư ký', key: 'secretary', width: 24 },
            { header: 'Phản biện', key: 'reviewer', width: 24 },
            { header: 'Ủy viên', key: 'member', width: 24 },
            { header: 'Tổng SV', key: 'studentCount', width: 12 },
            { header: 'Trạng thái lịch', key: 'scheduleStatus', width: 18 },
        ];

        const detailColumns = [
            { header: 'Hội đồng', key: 'councilName', width: 26 },
            { header: 'Ca', key: 'shift', width: 10 },
            { header: 'STT', key: 'order', width: 8 },
            { header: 'MSSV', key: 'studentCode', width: 16 },
            { header: 'Họ tên SV', key: 'studentName', width: 24 },
            { header: 'Lớp', key: 'className', width: 16 },
            { header: 'Tên đề tài', key: 'topicTitle', width: 38 },
            { header: 'GVHD', key: 'mentorName', width: 24 },
            { header: 'Trạng thái', key: 'status', width: 22 },
        ];

        const councilRows = [];
        const detailRows = [];

        councils.forEach((council, idx) => {
            const membersByRole = {
                CHAIRMAN: [],
                SECRETARY: [],
                REVIEWER: [],
                MEMBER: [],
            };
            (council.members || []).forEach((m) => {
                const label = formatLecturerTitleName(m.lecturer);
                if (label && membersByRole[m.roleInCouncil]) {
                    membersByRole[m.roleInCouncil].push(label);
                }
            });

            const regMap = new Map();
            const rawRegs = council.councilType === 'OUTLINE_REVIEW'
                ? [...(council.outlineRegistrations || []), ...(council.registrations || [])]
                : [...(council.defenseRegistrations || []), ...(council.registrations || [])];

            rawRegs.forEach((reg) => {
                if (reg?.id && !regMap.has(reg.id)) {
                    regMap.set(reg.id, reg);
                }
            });

            let regs = Array.from(regMap.values());
            if (!scope.global) {
                regs = regs.filter((reg) => matchesReportDepartment(reg, scope.departments));
                if (regs.length === 0) {
                    return;
                }
            }

            regs.sort((a, b) => {
                const shiftA = a.defenseSessionShift || '';
                const shiftB = b.defenseSessionShift || '';
                if (shiftA !== shiftB) return shiftA.localeCompare(shiftB);
                return (a.defenseOrderInShift || 999) - (b.defenseOrderInShift || 999);
            });

            councilRows.push({
                stt: idx + 1,
                name: council.name || `Hội đồng #${council.id}`,
                councilType: council.councilType === 'OUTLINE_REVIEW' ? 'HĐ Đề cương' : 'HĐ Bảo vệ',
                semester: council.semester?.code || council.semester?.name || '',
                defenseDate: council.defenseDate
                    ? new Date(council.defenseDate).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
                    : '',
                location: council.location || '',
                chairman: membersByRole.CHAIRMAN.join(', '),
                secretary: membersByRole.SECRETARY.join(', '),
                reviewer: membersByRole.REVIEWER.join(', '),
                member: membersByRole.MEMBER.join(', '),
                studentCount: regs.length,
                scheduleStatus: council.schedulePublishedAt ? 'Đã công bố' : 'Chưa công bố',
            });

            regs.forEach((reg, rIdx) => {
                detailRows.push({
                    councilName: council.name || `Hội đồng #${council.id}`,
                    shift: formatShiftLabel(reg.defenseSessionShift),
                    order: reg.defenseOrderInShift || rIdx + 1,
                    studentCode: reg.student?.code || '',
                    studentName: reg.student?.fullName || '',
                    className: reg.student?.department || '',
                    topicTitle: reg.adjustedTitle || reg.bm01ApprovedTitleSnapshot || reg.topic?.title || '',
                    mentorName: formatLecturerTitleName(reg.topic?.mentor),
                    status: reg.status || '',
                });
            });
        });

        buildStyledSheet(workbook, 'DanhSachHoiDong', councilColumns, councilRows);
        buildStyledSheet(workbook, 'LichChiTietSinhVien', detailColumns, detailRows);

        const semCode = councils[0]?.semester?.code || targetSemester?.code || 'HocKy';
        return sendWorkbookAsResponse(res, workbook, `Danh_Sach_Hoi_Dong_${semCode}.xlsx`);
    } catch (error) {
        return next(error);
    }
};

/**
 * GET /api/reports/export-defense-scorebook-excel
 */
const exportDefenseScorebookExcel = async (req, res, next) => {
    try {
        const scope = await requireReportScope(req, res);
        if (!scope) return;

        const { semesterId, councilId } = req.query;
        const parsedCouncilId = councilId ? Number.parseInt(councilId, 10) : null;
        const targetSemester = parsedCouncilId ? null : await resolveTargetSemester(semesterId);

        if (!parsedCouncilId && !targetSemester) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy học kỳ yêu cầu.' });
        }

        const where = {
            defenseCouncilId: parsedCouncilId || { not: null },
            ...(!parsedCouncilId && targetSemester ? { semesterId: targetSemester.id } : {}),
            ...(!scope.global ? buildRegistrationDepartmentWhere(scope.departments) : {}),
        };

        let registrations = await prisma.topicRegistration.findMany({
            where,
            include: {
                semester: true,
                student: true,
                topic: { include: { mentor: true } },
                defenseCouncil: {
                    include: {
                        members: {
                            where: { isActive: true },
                            select: { lecturerId: true, roleInCouncil: true },
                        },
                    },
                },
                bm04Evaluation: true,
                defenseResult: {
                    include: {
                        approvals: {
                            orderBy: { createdAt: 'desc' },
                            take: 1,
                        },
                    },
                },
                defenseMemberScores: {
                    where: { isEffective: true },
                },
                resultPublicationItems: {
                    include: {
                        publication: { select: { id: true, semesterId: true, type: true, publishedAt: true } },
                    },
                    orderBy: { createdAt: 'desc' },
                },
            },
            orderBy: [
                { defenseCouncilId: 'asc' },
                { defenseSessionShift: 'asc' },
                { defenseOrderInShift: 'asc' },
            ],
        });

        if (!scope.global) {
            registrations = registrations.filter((reg) => matchesReportDepartment(reg, scope.departments));
        }

        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'DACN System';
        workbook.created = new Date();

        const columns = [
            { header: 'STT', key: 'stt', width: 8 },
            { header: 'Hội đồng', key: 'councilName', width: 24 },
            { header: 'Ca', key: 'shift', width: 10 },
            { header: 'STT bảo vệ', key: 'order', width: 12 },
            { header: 'MSSV', key: 'studentCode', width: 16 },
            { header: 'Họ tên SV', key: 'studentName', width: 24 },
            { header: 'Lớp', key: 'className', width: 16 },
            { header: 'Tên đề tài', key: 'topicTitle', width: 38 },
            { header: 'GVHD', key: 'mentorName', width: 24 },
            { header: 'Điểm GVHD', key: 'advisorScore', width: 16 },
            { header: 'Điểm Chủ tịch', key: 'chairScore', width: 15 },
            { header: 'Điểm Thư ký', key: 'secretaryScore', width: 15 },
            { header: 'Điểm Phản biện', key: 'reviewerScore', width: 15 },
            { header: 'Điểm Ủy viên', key: 'memberScore', width: 15 },
            { header: 'Điểm TB HĐ', key: 'councilAvg', width: 18 },
            { header: 'Chênh lệch Max-Min', key: 'scoreDelta', width: 18 },
            { header: 'Cảnh báo lệch (>=1.5)', key: 'discrepancyWarning', width: 22 },
            { header: 'Điểm tổng kết (100%)', key: 'finalScore', width: 20 },
            { header: 'Xếp loại', key: 'gradeLabel', width: 15 },
            { header: 'Trạng thái sổ điểm', key: 'scorebookStatus', width: 22 },
        ];

        const rows = registrations.map((reg, idx) => {
            const memberRoleMap = new Map();
            (reg.defenseCouncil?.members || []).forEach((m) => {
                memberRoleMap.set(m.lecturerId, m.roleInCouncil);
            });

            const scoresByRole = {
                CHAIRMAN: null,
                SECRETARY: null,
                REVIEWER: null,
                MEMBER: null,
            };
            const numericScores = [];

            (reg.defenseMemberScores || []).forEach((ms) => {
                const role = ms.roleInCouncilSnapshot || memberRoleMap.get(ms.evaluatorId);
                if (ms.finalScore !== null && ms.finalScore !== undefined && Number.isFinite(Number(ms.finalScore))) {
                    const val = Number(ms.finalScore);
                    numericScores.push(val);
                    if (role && scoresByRole[role] === null) {
                        scoresByRole[role] = val;
                    }
                }
            });

            const scoreDelta = numericScores.length >= 2
                ? Math.round((Math.max(...numericScores) - Math.min(...numericScores)) * 100) / 100
                : null;
            const discrepancyWarning = scoreDelta !== null && scoreDelta >= 1.5
                ? `Cảnh báo lệch ${scoreDelta}`
                : 'Bình thường';

            const advisorScore = reg.defenseResult?.advisorScoreSnapshot
                ?? reg.bm04Evaluation?.advisorScore
                ?? null;
            const councilAvg = reg.defenseResult?.councilAverageScore ?? null;
            const finalScore = getOfficialPublishedScore(reg)
                ?? reg.defenseResult?.roundedFinalScore
                ?? reg.defenseResult?.finalScore
                ?? null;

            const publishedItem = getPublishedPublicationItem(reg);
            const latestApproval = reg.defenseResult?.approvals?.[0] || null;
            let scorebookStatus = 'Chưa khóa';
            if (publishedItem) scorebookStatus = 'Đã công bố';
            else if (latestApproval?.status === 'APPROVED') scorebookStatus = 'Viện đã duyệt';
            else if (reg.defenseResult?.scoreLocked || reg.defenseCouncil?.scoreBookLocked) scorebookStatus = 'Đã khóa sổ điểm';

            return {
                stt: idx + 1,
                councilName: reg.defenseCouncil?.name || '',
                shift: formatShiftLabel(reg.defenseSessionShift),
                order: reg.defenseOrderInShift || '',
                studentCode: reg.student?.code || '',
                studentName: reg.student?.fullName || '',
                className: reg.student?.department || '',
                topicTitle: reg.adjustedTitle || reg.bm01ApprovedTitleSnapshot || reg.topic?.title || '',
                mentorName: formatLecturerTitleName(reg.topic?.mentor),
                advisorScore: advisorScore !== null ? Number(advisorScore) : '',
                chairScore: scoresByRole.CHAIRMAN !== null ? scoresByRole.CHAIRMAN : '',
                secretaryScore: scoresByRole.SECRETARY !== null ? scoresByRole.SECRETARY : '',
                reviewerScore: scoresByRole.REVIEWER !== null ? scoresByRole.REVIEWER : '',
                memberScore: scoresByRole.MEMBER !== null ? scoresByRole.MEMBER : '',
                councilAvg: councilAvg !== null ? Number(councilAvg) : '',
                scoreDelta: scoreDelta !== null ? scoreDelta : '',
                discrepancyWarning,
                finalScore: finalScore !== null ? Number(finalScore) : '',
                gradeLabel: resolveGradeLabel(finalScore),
                scorebookStatus,
            };
        });

        buildStyledSheet(workbook, 'SoDiemBaoVe', columns, rows);
        const semCode = registrations[0]?.semester?.code || targetSemester?.code || 'HocKy';
        return sendWorkbookAsResponse(res, workbook, `So_Diem_Bao_Ve_${semCode}.xlsx`);
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    getOverviewReport,
    getLecturerWorkloadReport,
    exportAcademicSummaryExcel,
    exportLecturerWorkloadExcel,
    exportCouncilsExcel,
    exportDefenseScorebookExcel,
};
