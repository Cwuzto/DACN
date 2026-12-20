import { useEffect, useMemo, useRef, useState } from 'react';
import {
    Button,
    message,
    Modal,
    Popconfirm,
    Select,
    Tag,
    Tooltip,
} from 'antd';
import {
    AuditOutlined,
    BarChartOutlined,
    CheckCircleOutlined,
    CheckOutlined,
    ClockCircleOutlined,
    CopyOutlined,
    DeleteOutlined,
    DownOutlined,
    EditOutlined,
    ExclamationCircleOutlined,
    InfoCircleOutlined,
    LockOutlined,
    PlusOutlined,
    ReloadOutlined,
    RightOutlined,
    SaveOutlined,
    SlidersOutlined,
    WarningOutlined,
} from '@ant-design/icons';
import useAuthStore from '../../stores/authStore';
import useUnsavedChangesStore from '../../stores/useUnsavedChangesStore';
import { queryKeys } from '../../query/queryKeys';
import { useRubricVersions, useRubricDetail, useRubricMutation } from '../../queries/rubricQueries';
import { useSemesters } from '../../queries/semesterQueries';
import QueryPanel from '../../components/common/QueryPanel';
import AuthorizedAction from '../../components/common/AuthorizedAction';
import PageHeader from '../../components/common/PageHeader';
import { formatSemesterLabel } from '../../utils/semesterDisplay';

const round2 = (num) => Math.round((Number(num) || 0) * 100) / 100;

const buildRubricDraftSnapshot = ({ title, description, scoreLevelPolicy, categories }) =>
    JSON.stringify({
        title: String(title || '').trim(),
        description: String(description || '').trim(),
        scoreLevelPolicy: scoreLevelPolicy || null,
        categories: (categories || []).map((cat) => ({
            code: String(cat.code || '').trim(),
            name: String(cat.name || '').trim(),
            description: String(cat.description || '').trim(),
            maxScore: Number(cat.maxScore) || 0,
            criteria: (cat.criteria || []).map((cri) => ({
                code: String(cri.code || '').trim(),
                cloCode: String(cri.cloCode || '').trim(),
                label: String(cri.label || '').trim(),
                description: String(cri.description || '').trim(),
                maxScore: Number(cri.maxScore) || 0,
                levelGoodDesc: String(cri.levelGoodDesc ?? cri.descGood ?? '').trim(),
                levelFairDesc: String(cri.levelFairDesc ?? cri.descFair ?? '').trim(),
                levelAverageDesc: String(cri.levelAverageDesc ?? cri.descAverage ?? '').trim(),
                levelPoorDesc: String(cri.levelPoorDesc ?? cri.descPoor ?? '').trim(),
            })),
        })),
    });

const DEFAULT_SCORE_LEVEL_POLICY = {
    good: { minPercent: 85, maxPercent: 100, suggestedPercent: 90 },
    fair: { minPercent: 70, maxPercent: 85, suggestedPercent: 75 },
    average: { minPercent: 50, maxPercent: 70, suggestedPercent: 60 },
    poor: { minPercent: 0, maxPercent: 50, suggestedPercent: 30 },
};

const SCORE_LEVEL_META = [
    { key: 'good', label: 'Tốt', color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0', upperInclusive: true },
    { key: 'fair', label: 'Khá', color: '#0284c7', bg: '#f0f9ff', border: '#bae6fd', upperInclusive: false },
    { key: 'average', label: 'Trung bình', color: '#d97706', bg: '#fffbeb', border: '#fde68a', upperInclusive: false },
    { key: 'poor', label: 'Kém', color: '#dc2626', bg: '#fef2f2', border: '#fecaca', upperInclusive: false },
];

const cloneDefaultScoreLevelPolicy = () => ({
    good: { ...DEFAULT_SCORE_LEVEL_POLICY.good },
    fair: { ...DEFAULT_SCORE_LEVEL_POLICY.fair },
    average: { ...DEFAULT_SCORE_LEVEL_POLICY.average },
    poor: { ...DEFAULT_SCORE_LEVEL_POLICY.poor },
});

const normalizeScoreLevelPolicy = (policy) => {
    const result = {};
    for (const { key } of SCORE_LEVEL_META) {
        const def = DEFAULT_SCORE_LEVEL_POLICY[key];
        const raw = policy && typeof policy === 'object' ? policy[key] : null;
        result[key] = {
            minPercent: raw && raw.minPercent !== '' && raw.minPercent !== null && raw.minPercent !== undefined && Number.isFinite(Number(raw.minPercent))
                ? Number(raw.minPercent)
                : def.minPercent,
            maxPercent: raw && raw.maxPercent !== '' && raw.maxPercent !== null && raw.maxPercent !== undefined && Number.isFinite(Number(raw.maxPercent))
                ? Number(raw.maxPercent)
                : def.maxPercent,
            suggestedPercent: raw && raw.suggestedPercent !== '' && raw.suggestedPercent !== null && raw.suggestedPercent !== undefined && Number.isFinite(Number(raw.suggestedPercent))
                ? Number(raw.suggestedPercent)
                : def.suggestedPercent,
        };
    }
    return result;
};

const sanitizeScoreLevelPolicy = (policy) => {
    const source = policy || DEFAULT_SCORE_LEVEL_POLICY;
    const result = {};
    for (const { key } of SCORE_LEVEL_META) {
        const def = DEFAULT_SCORE_LEVEL_POLICY[key];
        const raw = source[key] || def;
        const parseNumeric = (val) => {
            if (val === '' || val === null || val === undefined) return null;
            const num = Number(val);
            return Number.isFinite(num) ? num : null;
        };
        result[key] = {
            minPercent: parseNumeric(raw.minPercent),
            maxPercent: parseNumeric(raw.maxPercent),
            suggestedPercent: parseNumeric(raw.suggestedPercent),
        };
    }
    return result;
};

const formatPolicyRangeText = (levelMeta, levelPolicy) => {
    const min = levelPolicy?.minPercent ?? '—';
    const max = levelPolicy?.maxPercent ?? '—';
    const suggested = levelPolicy?.suggestedPercent ?? '—';
    const upperPrefix = levelMeta.upperInclusive ? '' : '<';
    return `${min}% – ${upperPrefix}${max}% · Gợi ý ${suggested}%`;
};

export default function RubricManagementPage() {
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);

    const versionsQuery = useRubricVersions(scope);
    const rubricMutation = useRubricMutation(scope);
    const semestersQuery = useSemesters(scope);
    const semesters = useMemo(
        () => (Array.isArray(semestersQuery.data) ? semestersQuery.data : []),
        [semestersQuery.data]
    );
    const defaultSemester = useMemo(
        () => semesters.find((s) => s.isActive || s.status === 'ACTIVE') || semesters[0] || null,
        [semesters]
    );

    const versions = useMemo(() => versionsQuery.data?.versions || [], [versionsQuery.data?.versions]);

    // Tab state: 'rubric' | 'history'
    const [activeTab, setActiveTab] = useState('rubric');

    // Active Rubric Editing state
    const [activeRubricId, setActiveRubricId] = useState(null);
    const hasAutoSelectedRef = useRef(false);
    const detailQuery = useRubricDetail(scope, activeRubricId, Boolean(activeRubricId));

    const [formTitle, setFormTitle] = useState('Barem đánh giá bảo vệ đồ án tốt nghiệp khóa mới');
    const [formDescription, setFormDescription] = useState('Barem đánh giá chuẩn hóa theo quy chế học vụ.');
    const [formCategories, setFormCategories] = useState([]);
    const [formScoreLevelPolicy, setFormScoreLevelPolicy] = useState(cloneDefaultScoreLevelPolicy);
    const [saveError, setSaveError] = useState('');
    const [saving, setSaving] = useState(false);
    const [savedSnapshot, setSavedSnapshot] = useState('');
    const [policyExpanded, setPolicyExpanded] = useState(false);
    const [collapsedCategories, setCollapsedCategories] = useState(() => new Set());
    const [expandedCriteriaKeys, setExpandedCriteriaKeys] = useState(() => new Set());
    const setDirtyState = useUnsavedChangesStore((state) => state.setDirtyState);
    const clearDirtyState = useUnsavedChangesStore((state) => state.clearDirtyState);

    const toggleCategoryCollapse = (catKey) => {
        setCollapsedCategories((prev) => {
            const next = new Set(prev);
            if (next.has(catKey)) next.delete(catKey);
            else next.add(catKey);
            return next;
        });
    };

    const toggleCriterionExpand = (criKey) => {
        setExpandedCriteriaKeys((prev) => {
            const next = new Set(prev);
            if (next.has(criKey)) next.delete(criKey);
            else next.add(criKey);
            return next;
        });
    };

    const allCriteriaKeys = useMemo(
        () =>
            formCategories.flatMap((cat, catIdx) =>
                (cat.criteria || []).map((cri, criIdx) => `${cat.id || catIdx}::${cri.id || criIdx}`)
            ),
        [formCategories]
    );
    const areAllCriteriaExpanded =
        allCriteriaKeys.length > 0 && allCriteriaKeys.every((key) => expandedCriteriaKeys.has(key));

    const toggleAllCriteriaExpand = () => {
        if (areAllCriteriaExpanded) {
            setExpandedCriteriaKeys(new Set());
        } else {
            setExpandedCriteriaKeys(new Set(allCriteriaKeys));
        }
    };

    // Lock Rubric Modal state
    const [lockModalOpen, setLockModalOpen] = useState(false);
    const [lockTargetId, setLockTargetId] = useState(null);
    const [lockSemesterId, setLockSemesterId] = useState(null);
    const [locking, setLocking] = useState(false);

    // Clone Modal state
    const [cloneModalOpen, setCloneModalOpen] = useState(false);
    const [cloneSourceId, setCloneSourceId] = useState(null);
    const [cloneSourcePolicy, setCloneSourcePolicy] = useState(cloneDefaultScoreLevelPolicy);
    const [cloneVersionName, setCloneVersionName] = useState('');
    const [cloneTitle, setCloneTitle] = useState('');
    const [cloning, setCloning] = useState(false);

    // Auto pick active rubric once when versions arrive and no rubric selected
    useEffect(() => {
        if (!hasAutoSelectedRef.current && versions.length > 0 && !activeRubricId) {
            const currentActive = versions.find((v) => v.isActive) || versions[0];
            if (currentActive) {
                hasAutoSelectedRef.current = true;
                setActiveRubricId(currentActive.id);
            }
        }
    }, [versions, activeRubricId]);

    // Populate draft builder only when active rubric changes or first loaded, preserving edits across background refreshes
    const lastLoadedRubricIdRef = useRef(null);
    useEffect(() => {
        if (detailQuery.data && detailQuery.data.id === activeRubricId && lastLoadedRubricIdRef.current !== activeRubricId) {
            const r = detailQuery.data;
            const versionFallback = versions.find((v) => v.id === activeRubricId);
            const loadedTitle = r.title || '';
            const loadedDesc = r.description || '';
            const loadedCategories = (r.categories || []).map((cat) => ({
                ...cat,
                criteria: (cat.criteria || []).map((cri) => ({
                    ...cri,
                    levelGoodDesc: cri.levelGoodDesc ?? cri.descGood ?? '',
                    levelFairDesc: cri.levelFairDesc ?? cri.descFair ?? '',
                    levelAverageDesc: cri.levelAverageDesc ?? cri.descAverage ?? '',
                    levelPoorDesc: cri.levelPoorDesc ?? cri.descPoor ?? '',
                    descGood: cri.descGood ?? cri.levelGoodDesc ?? '',
                    descFair: cri.descFair ?? cri.levelFairDesc ?? '',
                    descAverage: cri.descAverage ?? cri.levelAverageDesc ?? '',
                    descPoor: cri.descPoor ?? cri.levelPoorDesc ?? '',
                })),
            }));
            const loadedPolicy = normalizeScoreLevelPolicy(r.scoreLevelPolicy || versionFallback?.scoreLevelPolicy);
            setFormTitle(loadedTitle);
            setFormDescription(loadedDesc);
            setFormCategories(loadedCategories);
            setFormScoreLevelPolicy(loadedPolicy);
            setSavedSnapshot(buildRubricDraftSnapshot({
                title: loadedTitle,
                description: loadedDesc,
                scoreLevelPolicy: loadedPolicy,
                categories: loadedCategories,
            }));
            setSaveError('');
            lastLoadedRubricIdRef.current = activeRubricId;
        }
    }, [detailQuery.data, activeRubricId, versions]);

    const currentSnapshot = useMemo(
        () => buildRubricDraftSnapshot({
            title: formTitle,
            description: formDescription,
            scoreLevelPolicy: formScoreLevelPolicy,
            categories: formCategories,
        }),
        [formTitle, formDescription, formScoreLevelPolicy, formCategories]
    );

    const isDirty = Boolean(savedSnapshot) && currentSnapshot !== savedSnapshot;

    useEffect(() => {
        setDirtyState(
            isDirty,
            'Bạn có thay đổi cấu hình Rubric chưa lưu. Nếu rời khỏi hoặc chuyển trang, các chỉnh sửa đang làm sẽ bị mất.'
        );
        return () => clearDirtyState();
    }, [isDirty, setDirtyState, clearDirtyState]);

    useEffect(() => {
        if (!isDirty) return undefined;
        const handleBeforeUnload = (event) => {
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [isDirty]);

    const confirmDiscardIfDirty = (onProceed, customText) => {
        if (!isDirty) {
            onProceed?.();
            return;
        }
        Modal.confirm({
            title: 'Thay đổi Rubric chưa được lưu',
            content: customText || 'Bạn đang có chỉnh sửa Rubric chưa lưu. Tiếp tục thao tác này sẽ làm mất các thay đổi hiện tại.',
            okText: 'Bỏ thay đổi & tiếp tục',
            okButtonProps: { danger: true },
            cancelText: 'Ở lại tiếp tục sửa',
            onOk: () => onProceed?.(),
        });
    };

    const currentRubric = useMemo(() => {
        if (!activeRubricId) return null;
        if (detailQuery.data && detailQuery.data.id === activeRubricId) {
            return detailQuery.data;
        }
        return versions.find((v) => v.id === activeRubricId) || null;
    }, [activeRubricId, detailQuery.data, versions]);

    const isUsedInGrading = Boolean(
        currentRubric?.isLockedByGrading
        || Number(currentRubric?.totalGradedSubmissions || 0) > 0
        || Number(currentRubric?.usedInScoringCount || 0) > 0
    );

    const isRubricLocked = Boolean(
        currentRubric?.isLocked
        || currentRubric?.lockedAt
        || currentRubric?.isActive
        || (currentRubric?.status && currentRubric.status !== 'DRAFT')
    );

    const canEditScoreLevelPolicy = !activeRubricId || (Boolean(currentRubric) && !isRubricLocked && !isUsedInGrading);

    // Active version summary
    const activeVersionObj = useMemo(() => {
        return versions.find((v) => v.isActive) || versions[0] || null;
    }, [versions]);

    const lockedVersionsCount = useMemo(
        () => versions.filter((v) => v.isLocked || Boolean(v.lockedAt)).length,
        [versions]
    );

    const draftVersionsCount = useMemo(
        () => versions.filter((v) => !v.isActive && v.status !== 'ARCHIVED').length,
        [versions]
    );

    // Real-time calculation of total score
    const totalScore = useMemo(() => {
        const sum = formCategories.reduce((acc, cat) => acc + (Number(cat.maxScore) || 0), 0);
        return round2(sum);
    }, [formCategories]);

    const totalCriteriaCount = useMemo(() => {
        return formCategories.reduce((acc, cat) => acc + (cat.criteria?.length || 0), 0);
    }, [formCategories]);

    const isScoreValid = totalScore === 10.0;

    // Builder manipulations
    const handleAddCategory = () => {
        const nextIdx = formCategories.length + 1;
        setFormCategories((prev) => [
            ...prev,
            {
                id: `cat_new_${Date.now()}`,
                code: `CAT_${nextIdx}`,
                name: `${nextIdx}. Nhóm mục mới`,
                description: '',
                maxScore: 1.0,
                criteria: [
                    {
                        id: `cri_new_${Date.now()}`,
                        code: `CRI_${nextIdx}_1`,
                        label: 'Tiêu chí mới',
                        description: '',
                        maxScore: 1.0,
                    },
                ],
            },
        ]);
    };

    const handleDeleteCategory = (catIndex) => {
        setFormCategories((prev) => prev.filter((_, idx) => idx !== catIndex));
    };

    const handleUpdateCategory = (catIndex, field, value) => {
        setFormCategories((prev) =>
            prev.map((cat, idx) => (idx === catIndex ? { ...cat, [field]: value } : cat))
        );
    };

    const handleAddCriterion = (catIndex) => {
        setFormCategories((prev) =>
            prev.map((cat, idx) => {
                if (idx !== catIndex) return cat;
                const nextCriIdx = (cat.criteria || []).length + 1;
                return {
                    ...cat,
                    criteria: [
                        ...(cat.criteria || []),
                        {
                            id: `cri_new_${Date.now()}_${nextCriIdx}`,
                            code: `${cat.code || 'CAT'}_CRI_${nextCriIdx}`,
                            label: `Tiêu chí ${nextCriIdx}`,
                            description: '',
                            cloCode: 'CLO1',
                            levelGoodDesc: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                            levelFairDesc: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                            levelAverageDesc: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                            levelPoorDesc: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                            descGood: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                            descFair: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                            descAverage: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                            descPoor: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                            maxScore: 0.5,
                        },
                    ],
                };
            })
        );
    };

    const handleLockRubric = (id) => {
        const targetId = id || activeRubricId;
        if (!targetId) {
            message.warning('Vui lòng chọn một phiên bản Rubric để khóa.');
            return;
        }
        const targetVer = versions.find((v) => v.id === targetId) || currentRubric;
        setLockTargetId(targetId);
        setLockSemesterId(targetVer?.semesterId || defaultSemester?.id || null);
        setLockModalOpen(true);
    };

    const handleConfirmLockRubric = async () => {
        if (!lockTargetId) return;
        if (!lockSemesterId) {
            message.warning('Vui lòng chọn học kỳ áp dụng trước khi khóa Rubric.');
            return;
        }
        try {
            setLocking(true);
            await rubricMutation.mutateAsync({
                action: 'lockRubric',
                args: [lockTargetId, { semesterId: Number(lockSemesterId) }],
            });
            message.success('Đã kích hoạt & khóa phiên bản Rubric cho học kỳ thành công!');
            setLockModalOpen(false);
            lastLoadedRubricIdRef.current = null;
        } catch (error) {
            message.error(error?.response?.data?.message || error?.message || 'Không thể khóa phiên bản Rubric');
        } finally {
            setLocking(false);
        }
    };

    const handleRestoreDefaultRubric = async (id) => {
        const targetId = id || activeRubricId;
        if (!targetId) {
            message.warning('Vui lòng chọn một phiên bản Rubric để khôi phục.');
            return;
        }
        try {
            await rubricMutation.mutateAsync({ action: 'restoreDefault', args: [targetId] });
            message.success('Đã khôi phục barem mẫu chuẩn 4 nhóm 14 mục (10.0đ)!');
            lastLoadedRubricIdRef.current = null;
        } catch (error) {
            message.error(error.message || 'Không thể khôi phục barem mẫu chuẩn');
        }
    };

    const handleDeleteCriterion = (catIndex, criIndex) => {
        setFormCategories((prev) =>
            prev.map((cat, idx) => {
                if (idx !== catIndex) return cat;
                return {
                    ...cat,
                    criteria: cat.criteria.filter((_, cIdx) => cIdx !== criIndex),
                };
            })
        );
    };

    const handleUpdateCriterion = (catIndex, criIndex, field, value) => {
        setFormCategories((prev) =>
            prev.map((cat, idx) => {
                if (idx !== catIndex) return cat;
                return {
                    ...cat,
                    criteria: cat.criteria.map((cri, cIdx) => {
                        if (cIdx !== criIndex) return cri;
                        const updated = { ...cri, [field]: value };
                        if (field === 'levelGoodDesc') updated.descGood = value;
                        if (field === 'descGood') updated.levelGoodDesc = value;
                        if (field === 'levelFairDesc') updated.descFair = value;
                        if (field === 'descFair') updated.levelFairDesc = value;
                        if (field === 'levelAverageDesc') updated.descAverage = value;
                        if (field === 'descAverage') updated.levelAverageDesc = value;
                        if (field === 'levelPoorDesc') updated.descPoor = value;
                        if (field === 'descPoor') updated.levelPoorDesc = value;
                        return updated;
                    }),
                };
            })
        );
    };

    const handleUpdateScoreLevelField = (levelKey, field, rawValue) => {
        setSaveError('');
        setFormScoreLevelPolicy((prev) => ({
            ...prev,
            [levelKey]: {
                ...(prev[levelKey] || DEFAULT_SCORE_LEVEL_POLICY[levelKey]),
                [field]: rawValue === '' ? '' : Number(rawValue),
            },
        }));
    };

    const handleResetDefaultPolicy = () => {
        setSaveError('');
        setFormScoreLevelPolicy(cloneDefaultScoreLevelPolicy());
    };

    // Save rubric builder changes
    const handleSaveRubric = async () => {
        setSaveError('');
        if (!isScoreValid) {
            const msg = `Tổng điểm toàn barem hiện tại là ${totalScore}đ. Bắt buộc phải bằng chính xác 10.0đ.`;
            setSaveError(msg);
            message.warning(msg);
            return;
        }

        for (const cat of formCategories) {
            const sumCri = round2(
                (cat.criteria || []).reduce((sum, cri) => sum + (Number(cri.maxScore) || 0), 0)
            );
            if (sumCri !== Number(cat.maxScore)) {
                const msg = `Tổng điểm tiêu chí trong nhóm "${cat.name}" là ${sumCri}đ, chưa khớp với điểm nhóm (${cat.maxScore}đ).`;
                setSaveError(msg);
                message.warning(msg);
                return;
            }
        }

        try {
            setSaving(true);
            const payload = {
                title: formTitle.trim(),
                description: formDescription.trim(),
                scoreLevelPolicy: sanitizeScoreLevelPolicy(formScoreLevelPolicy),
                categories: formCategories.map((cat, catIdx) => ({
                    code: (cat.code || `CAT_${catIdx + 1}`).trim().toUpperCase(),
                    name: cat.name.trim(),
                    description: cat.description ? cat.description.trim() : null,
                    maxScore: Number(cat.maxScore),
                    orderIndex: catIdx + 1,
                    criteria: (cat.criteria || []).map((cri, criIdx) => {
                        const levelGoodDesc = cri.levelGoodDesc ?? cri.descGood ?? null;
                        const levelFairDesc = cri.levelFairDesc ?? cri.descFair ?? null;
                        const levelAverageDesc = cri.levelAverageDesc ?? cri.descAverage ?? null;
                        const levelPoorDesc = cri.levelPoorDesc ?? cri.descPoor ?? null;
                        return {
                            code: (cri.code || `CRI_${catIdx + 1}_${criIdx + 1}`).trim().toUpperCase(),
                            label: cri.label.trim(),
                            description: cri.description ? cri.description.trim() : null,
                            cloCode: cri.cloCode ? cri.cloCode.trim() : null,
                            levelGoodDesc: levelGoodDesc ? String(levelGoodDesc).trim() : null,
                            levelFairDesc: levelFairDesc ? String(levelFairDesc).trim() : null,
                            levelAverageDesc: levelAverageDesc ? String(levelAverageDesc).trim() : null,
                            levelPoorDesc: levelPoorDesc ? String(levelPoorDesc).trim() : null,
                            descGood: levelGoodDesc ? String(levelGoodDesc).trim() : null,
                            descFair: levelFairDesc ? String(levelFairDesc).trim() : null,
                            descAverage: levelAverageDesc ? String(levelAverageDesc).trim() : null,
                            descPoor: levelPoorDesc ? String(levelPoorDesc).trim() : null,
                            maxScore: Number(cri.maxScore),
                            orderIndex: criIdx + 1,
                        };
                    }),
                })),
            };

            if (activeRubricId) {
                const res = await rubricMutation.mutateAsync({ action: 'updateRubric', args: [activeRubricId, payload] });
                const nextPolicy = res?.data?.scoreLevelPolicy
                    ? normalizeScoreLevelPolicy(res.data.scoreLevelPolicy)
                    : formScoreLevelPolicy;
                if (res?.data?.scoreLevelPolicy) {
                    setFormScoreLevelPolicy(nextPolicy);
                }
                setSavedSnapshot(buildRubricDraftSnapshot({
                    title: formTitle,
                    description: formDescription,
                    scoreLevelPolicy: nextPolicy,
                    categories: formCategories,
                }));
                lastLoadedRubricIdRef.current = null;
                message.success('Đã lưu cấu hình Rubric thành công!');
            } else {
                payload.version = `v${versions.length + 1}`;
                const res = await rubricMutation.mutateAsync({ action: 'createRubric', args: [payload] });
                message.success('Đã tạo phiên bản Rubric mới thành công!');
                lastLoadedRubricIdRef.current = null;
                const nextPolicy = res.data?.scoreLevelPolicy
                    ? normalizeScoreLevelPolicy(res.data.scoreLevelPolicy)
                    : formScoreLevelPolicy;
                if (res.data?.scoreLevelPolicy) {
                    setFormScoreLevelPolicy(nextPolicy);
                }
                setSavedSnapshot(buildRubricDraftSnapshot({
                    title: formTitle,
                    description: formDescription,
                    scoreLevelPolicy: nextPolicy,
                    categories: formCategories,
                }));
                setActiveRubricId(res.data?.id);
            }
        } catch (error) {
            const errorMessage = error?.message || error?.response?.data?.message || 'Lưu phiên bản Rubric thất bại';
            setSaveError(errorMessage);
            message.error(errorMessage);
        } finally {
            setSaving(false);
        }
    };

    // Reset to default rubric (Barem gốc 4 nhóm - 16 tiêu chí - 10.0đ)
    const handleResetToDefault = () => {
        setFormCategories([
            {
                id: 'cat_def_1',
                code: 'CAT_RESEARCH_ORIGINALITY',
                name: 'Hình thức',
                description: 'Đánh giá phương pháp luận, khối lượng nghiên cứu và tính ứng dụng thực tiễn',
                maxScore: 1,
                criteria: [
                    {
                        id: 'cri_1_1',
                        code: 'METHODOLOGY',
                        label: 'Cấu trúc và hình thức trình bày',
                        description: '',
                        cloCode: 'CELO4',
                        levelGoodDesc: 'Phương pháp luận xuất sắc, mô hình giải thuật tối ưu.',
                        levelFairDesc: 'Phương pháp luận phù hợp, giải thuật đáp ứng yêu cầu.',
                        levelAverageDesc: 'Phương pháp luận ở mức cơ bản, giải thuật chưa tối ưu.',
                        levelPoorDesc: 'Phương pháp luận sai lệch, không có cơ sở lý thuyết.',
                        descGood: 'Phương pháp luận xuất sắc, mô hình giải thuật tối ưu.',
                        descFair: 'Phương pháp luận phù hợp, giải thuật đáp ứng yêu cầu.',
                        descAverage: 'Phương pháp luận ở mức cơ bản, giải thuật chưa tối ưu.',
                        descPoor: 'Phương pháp luận sai lệch, không có cơ sở lý thuyết.',
                        maxScore: 0.5,
                    },
                    {
                        id: 'cri_1_2',
                        code: 'COMPLEXITY',
                        label: 'Trích dẫn tài liệu tham khảo',
                        description: '',
                        cloCode: 'CELO6',
                        levelGoodDesc: 'Khối lượng lớn, phạm vi đề tài bao quát và sâu sắc.',
                        levelFairDesc: 'Khối lượng công việc đầy đủ, phạm vi hợp lý.',
                        levelAverageDesc: 'Khối lượng công việc ở mức vừa đủ, chưa đào sâu.',
                        levelPoorDesc: 'Khối lượng quá ít, không tương xứng khóa luận tốt nghiệp.',
                        descGood: 'Khối lượng lớn, phạm vi đề tài bao quát và sâu sắc.',
                        descFair: 'Khối lượng công việc đầy đủ, phạm vi hợp lý.',
                        descAverage: 'Khối lượng công việc ở mức vừa đủ, chưa đào sâu.',
                        descPoor: 'Khối lượng quá ít, không tương xứng khóa luận tốt nghiệp.',
                        maxScore: 0.25,
                    },
                    {
                        id: 'cri_1_3',
                        code: 'CAT_RESEARCH_ORIGINALITY_CRI_3',
                        label: 'Ngôn ngữ',
                        description: '',
                        cloCode: 'CELO5',
                        levelGoodDesc: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        levelFairDesc: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        levelAverageDesc: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        levelPoorDesc: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        descGood: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        descFair: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        descAverage: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        descPoor: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        maxScore: 0.25,
                    },
                ],
            },
            {
                id: 'cat_def_2',
                code: 'CAT_PRODUCT_CODEBASE',
                name: 'Nội dung',
                description: 'Chất lượng kiến trúc phần mềm, khả năng vận hành ổn định, test coverage',
                maxScore: 6,
                criteria: [
                    {
                        id: 'cri_2_1',
                        code: 'ARCHITECTURE',
                        label: 'Tổng quan nghiên cứu',
                        description: '',
                        cloCode: 'CELO2',
                        levelGoodDesc: 'Kiến trúc chuẩn mực, tuân thủ Clean Architecture/Design Patterns.',
                        levelFairDesc: 'Kiến trúc rõ ràng, cấu trúc mã nguồn gọn gàng.',
                        levelAverageDesc: 'Kiến trúc cơ bản, còn một số đoạn mã chưa tối ưu.',
                        levelPoorDesc: 'Không có kiến trúc, mã nguồn lộn xộn, khó bảo trì.',
                        descGood: 'Kiến trúc chuẩn mực, tuân thủ Clean Architecture/Design Patterns.',
                        descFair: 'Kiến trúc rõ ràng, cấu trúc mã nguồn gọn gàng.',
                        descAverage: 'Kiến trúc cơ bản, còn một số đoạn mã chưa tối ưu.',
                        descPoor: 'Không có kiến trúc, mã nguồn lộn xộn, khó bảo trì.',
                        maxScore: 0.5,
                    },
                    {
                        id: 'cri_2_2',
                        code: 'STABILITY_TEST',
                        label: 'Mục tiêu nghiên cứu',
                        description: '',
                        cloCode: 'CELO6',
                        levelGoodDesc: 'Demo hoàn hảo, kiểm thử tự động toàn diện, không có lỗi.',
                        levelFairDesc: 'Demo chạy ổn định, có kịch bản test đầy đủ.',
                        levelAverageDesc: 'Demo chạy được các tính năng chính, còn lỗi nhỏ.',
                        levelPoorDesc: 'Demo thất bại hoặc phát sinh lỗi nghiêm trọng.',
                        descGood: 'Demo hoàn hảo, kiểm thử tự động toàn diện, không có lỗi.',
                        descFair: 'Demo chạy ổn định, có kịch bản test đầy đủ.',
                        descAverage: 'Demo chạy được các tính năng chính, còn lỗi nhỏ.',
                        descPoor: 'Demo thất bại hoặc phát sinh lỗi nghiêm trọng.',
                        maxScore: 0.5,
                    },
                    {
                        id: 'cri_2_3',
                        code: 'CAT_PRODUCT_CODEBASE_CRI_3',
                        label: 'Phương pháp nghiên cứu',
                        description: '',
                        cloCode: 'CELO4',
                        levelGoodDesc: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        levelFairDesc: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        levelAverageDesc: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        levelPoorDesc: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        descGood: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        descFair: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        descAverage: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        descPoor: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        maxScore: 0.5,
                    },
                    {
                        id: 'cri_2_4',
                        code: 'CAT_PRODUCT_CODEBASE_CRI_4',
                        label: 'Nội dung nghiên cứu',
                        description: '',
                        cloCode: 'CELO2',
                        levelGoodDesc: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        levelFairDesc: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        levelAverageDesc: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        levelPoorDesc: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        descGood: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        descFair: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        descAverage: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        descPoor: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        maxScore: 0.5,
                    },
                    {
                        id: 'cri_2_5',
                        code: 'CAT_PRODUCT_CODEBASE_CRI_5',
                        label: 'Kết quả nghiên cứu',
                        description: '',
                        cloCode: 'CELO6',
                        levelGoodDesc: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        levelFairDesc: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        levelAverageDesc: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        levelPoorDesc: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        descGood: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        descFair: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        descAverage: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        descPoor: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        maxScore: 2,
                    },
                    {
                        id: 'cri_2_6',
                        code: 'CAT_PRODUCT_CODEBASE_CRI_6',
                        label: 'Tính mới và thời sự',
                        description: '',
                        cloCode: 'CELO4',
                        levelGoodDesc: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        levelFairDesc: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        levelAverageDesc: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        levelPoorDesc: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        descGood: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        descFair: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        descAverage: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        descPoor: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        maxScore: 0.75,
                    },
                    {
                        id: 'cri_2_7',
                        code: 'CAT_PRODUCT_CODEBASE_CRI_7',
                        label: 'Tính ứng dụng',
                        description: '',
                        cloCode: 'CELO4',
                        levelGoodDesc: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        levelFairDesc: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        levelAverageDesc: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        levelPoorDesc: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        descGood: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        descFair: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        descAverage: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        descPoor: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        maxScore: 1,
                    },
                    {
                        id: 'cri_2_8',
                        code: 'CAT_PRODUCT_CODEBASE_CRI_8',
                        label: 'Đề tài có bài báo',
                        description: '',
                        cloCode: 'CELO6',
                        levelGoodDesc: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        levelFairDesc: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        levelAverageDesc: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        levelPoorDesc: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        descGood: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        descFair: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        descAverage: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        descPoor: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        maxScore: 0.25,
                    },
                ],
            },
            {
                id: 'cat_def_3',
                code: 'CAT_PRESENTATION_QA',
                name: 'Bảo vệ trước Hội đồng',
                description: 'Slide trực quan, phong thái tự tin, trả lời đúng trọng tâm câu hỏi của HĐ',
                maxScore: 2,
                criteria: [
                    {
                        id: 'cri_3_1',
                        code: 'SLIDE_COMMUNICATION',
                        label: 'Khả năng trình bày và hình thức bản trình bày',
                        description: '',
                        cloCode: 'CELO5',
                        levelGoodDesc: 'Thuyết trình lôi cuốn, slide chuyên nghiệp, đúng giờ.',
                        levelFairDesc: 'Trình bày rõ ràng, slide trực quan, quản lý thời gian tốt.',
                        levelAverageDesc: 'Trình bày đạt yêu cầu, slide còn nhiều chữ hoặc hơi quá giờ.',
                        levelPoorDesc: 'Thuyết trình ấp úng, slide sơ sài, quá giờ nghiêm trọng.',
                        descGood: 'Thuyết trình lôi cuốn, slide chuyên nghiệp, đúng giờ.',
                        descFair: 'Trình bày rõ ràng, slide trực quan, quản lý thời gian tốt.',
                        descAverage: 'Trình bày đạt yêu cầu, slide còn nhiều chữ hoặc hơi quá giờ.',
                        descPoor: 'Thuyết trình ấp úng, slide sơ sài, quá giờ nghiêm trọng.',
                        maxScore: 0.5,
                    },
                    {
                        id: 'cri_3_2',
                        code: 'DEFENSE_QA',
                        label: 'Thái độ, cách ứng xử, bản lĩnh',
                        description: '',
                        cloCode: 'CELO5',
                        levelGoodDesc: 'Trả lời sắc bén, nắm vững bản chất học thuật.',
                        levelFairDesc: 'Trả lời đúng hầu hết câu hỏi của Hội đồng.',
                        levelAverageDesc: 'Trả lời được câu hỏi cơ bản, còn lúng túng câu hỏi nâng cao.',
                        levelPoorDesc: 'Không trả lời được câu hỏi chuyên môn cơ bản.',
                        descGood: 'Trả lời sắc bén, nắm vững bản chất học thuật.',
                        descFair: 'Trả lời đúng hầu hết câu hỏi của Hội đồng.',
                        descAverage: 'Trả lời được câu hỏi cơ bản, còn lúng túng câu hỏi nâng cao.',
                        descPoor: 'Không trả lời được câu hỏi chuyên môn cơ bản.',
                        maxScore: 0.5,
                    },
                    {
                        id: 'cri_3_3',
                        code: 'CAT_PRESENTATION_QA_CRI_3',
                        label: 'Nội dung trình bày',
                        description: '',
                        cloCode: 'CELO4',
                        levelGoodDesc: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        levelFairDesc: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        levelAverageDesc: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        levelPoorDesc: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        descGood: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        descFair: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        descAverage: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        descPoor: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        maxScore: 0.25,
                    },
                    {
                        id: 'cri_3_4',
                        code: 'CAT_PRESENTATION_QA_CRI_4',
                        label: 'Trả lời các câu hỏi',
                        description: '',
                        cloCode: 'CELO5',
                        levelGoodDesc: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        levelFairDesc: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        levelAverageDesc: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        levelPoorDesc: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        descGood: 'Thể hiện xuất sắc, vượt yêu cầu chuẩn đầu ra.',
                        descFair: 'Đáp ứng tốt các yêu cầu chuẩn đầu ra.',
                        descAverage: 'Đáp ứng mức cơ bản chuẩn đầu ra.',
                        descPoor: 'Chưa đạt yêu cầu chuẩn đầu ra.',
                        maxScore: 0.75,
                    },
                ],
            },
            {
                id: 'cat_def_4',
                code: 'CAT_REPORT_INTEGRITY',
                name: 'Công trình NCKH/ Giải thưởng NCKH, khởi nghiệp và đổi mới sáng tạo',
                description: 'Định dạng chuẩn Viện, trích dẫn chuẩn IEEE, tỷ lệ kiểm tra Turnitin < 15%',
                maxScore: 1,
                criteria: [
                    {
                        id: 'cri_4_1',
                        code: 'FORMAT_CITATIONS',
                        label: 'Công trình NCKH/ Giải thưởng NCKH, khởi nghiệp và đổi mới sáng tạo',
                        description: '',
                        cloCode: 'CELO2',
                        levelGoodDesc: 'Định dạng chuẩn mực, trích dẫn chuẩn xác, trình bày đẹp mắt.',
                        levelFairDesc: 'Định dạng tốt, trích dẫn tương đối đầy đủ.',
                        levelAverageDesc: 'Còn một số lỗi định dạng và trích dẫn nhỏ.',
                        levelPoorDesc: 'Định dạng cẩu thả, không tuân thủ mẫu của Viện.',
                        descGood: 'Định dạng chuẩn mực, trích dẫn chuẩn xác, trình bày đẹp mắt.',
                        descFair: 'Định dạng tốt, trích dẫn tương đối đầy đủ.',
                        descAverage: 'Còn một số lỗi định dạng và trích dẫn nhỏ.',
                        descPoor: 'Định dạng cẩu thả, không tuân thủ mẫu của Viện.',
                        maxScore: 1,
                    },
                ],
            },
        ]);
        message.info('Đã khôi phục bảng tiêu chuẩn Rubric mẫu chuẩn 10.00đ');
    };

    // Open clone modal
    const handleOpenClone = (rubric) => {
        const detailMatch = detailQuery.data?.id === rubric.id ? detailQuery.data : null;
        const inheritedPolicy = normalizeScoreLevelPolicy(
            rubric.scoreLevelPolicy || detailMatch?.scoreLevelPolicy
        );
        setCloneSourceId(rubric.id);
        setCloneSourcePolicy(inheritedPolicy);
        setCloneVersionName(`v${versions.length + 1}`);
        setCloneTitle(`Bản sao của ${rubric.title}`);
        setCloneModalOpen(true);
    };

    // Submit clone
    const handleCloneSubmit = async () => {
        if (!cloneVersionName.trim()) {
            message.warning('Vui lòng nhập mã phiên bản mới');
            return;
        }
        try {
            setCloning(true);
            const res = await rubricMutation.mutateAsync({
                action: 'createRubric',
                args: [{
                    version: cloneVersionName.trim().toLowerCase(),
                    title: cloneTitle.trim(),
                    cloneFromId: cloneSourceId,
                    scoreLevelPolicy: sanitizeScoreLevelPolicy(cloneSourcePolicy),
                }],
            });

            message.success('Đã nhân bản phiên bản mới thành công!');
            setCloneModalOpen(false);
            lastLoadedRubricIdRef.current = null;
            setSaveError('');
            setFormScoreLevelPolicy(normalizeScoreLevelPolicy(res.data?.scoreLevelPolicy || cloneSourcePolicy));
            setActiveRubricId(res.data?.id);
            setActiveTab('rubric');
        } catch (error) {
            message.error(error.message || 'Nhân bản thất bại');
        } finally {
            setCloning(false);
        }
    };

    // Activate rubric version
    const handleActivate = async (rubricId) => {
        try {
            await rubricMutation.mutateAsync({ action: 'activateRubric', args: [rubricId] });
            message.success('Đã kích hoạt phiên bản làm Barem chính thức của hệ thống!');
        } catch (error) {
            message.error(error.message || 'Kích hoạt thất bại');
        }
    };

    // Delete rubric version
    const handleDelete = async (rubricId) => {
        try {
            await rubricMutation.mutateAsync({ action: 'deleteRubric', args: [rubricId] });
            message.success('Đã xóa phiên bản nháp thành công');
            if (activeRubricId === rubricId) {
                setActiveRubricId(null);
                lastLoadedRubricIdRef.current = null;
            }
        } catch (error) {
            message.error(error.message || 'Xóa thất bại');
        }
    };

    return (
        <div className="space-y-5" data-od-id="view-rubric">
            <PageHeader
                icon={<AuditOutlined />}
                accent="amber"
                title="Quản lý Tiêu chí Chấm điểm (Rubric)"
                subtitle="Biên tập barem thang 10.0đ, chính sách mức điểm và lịch sử phiên bản Rubric."
                actions={
                    <>
                        <AuthorizedAction feature="rubric-config" action="manage">
                            <Button
                                type="primary"
                                icon={<PlusOutlined />}
                                onClick={() => {
                                    confirmDiscardIfDirty(() => {
                                        hasAutoSelectedRef.current = true;
                                        lastLoadedRubricIdRef.current = null;
                                        setActiveRubricId(null);
                                        setFormTitle('Barem đánh giá bảo vệ đồ án tốt nghiệp khóa mới');
                                        setFormDescription('Barem đánh giá chuẩn hóa theo quy chế học vụ.');
                                        setFormScoreLevelPolicy(cloneDefaultScoreLevelPolicy());
                                        setSavedSnapshot('__NEW_RUBRIC_DRAFT__');
                                        setSaveError('');
                                        handleResetToDefault();
                                        setActiveTab('rubric');
                                    });
                                }}
                            >
                                Tạo phiên bản mới
                            </Button>
                        </AuthorizedAction>
                        <AuthorizedAction feature="rubric-config" action="lock">
                            <Button
                                icon={<LockOutlined />}
                                onClick={() => {
                                    if (activeRubricId) {
                                        handleLockRubric(activeRubricId);
                                    } else {
                                        message.info('Vui lòng chọn một phiên bản để khóa cho học kỳ.');
                                    }
                                }}
                            >
                                Khóa cho học kỳ
                            </Button>
                        </AuthorizedAction>
                    </>
                }
            />

            {/* Navigation Tabs */}
            <div className="council-phase-nav">
                <button
                    type="button"
                    className={`phase-nav-btn ${activeTab === 'rubric' ? 'active' : ''}`}
                    onClick={() => setActiveTab('rubric')}
                >
                    <BarChartOutlined aria-hidden="true" />
                    <span>1. Biên tập Rubric</span>
                </button>
                <button
                    type="button"
                    className={`phase-nav-btn ${activeTab === 'history' ? 'active' : ''}`}
                    onClick={() => setActiveTab('history')}
                >
                    <ClockCircleOutlined aria-hidden="true" />
                    <span>2. Lịch sử phiên bản ({versions.length})</span>
                </button>
            </div>

            {/* TAB 1: BIÊN TẬP RUBRIC BUILDER */}
            {activeTab === 'rubric' && (
                <QueryPanel query={versionsQuery}>
                    <QueryPanel query={activeRubricId ? detailQuery : { isPending: false, isError: false, isFetching: false, data: true }}>
                        <div>
                    {/* Sticky Summary & Action Bar */}
                    <div className="sticky top-0 z-20 bg-white/95 backdrop-blur border border-slate-200 rounded-xl px-4 py-3 mb-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                            <div className="flex items-center gap-2">
                                <Tag color={activeVersionObj?.isActive ? 'green' : 'gold'} className="m-0 font-bold">
                                    {activeVersionObj?.version?.toUpperCase() || 'BẢN MỚI'}
                                </Tag>
                                <span className="text-xs font-medium text-slate-500">
                                    {activeVersionObj?.isActive ? 'Đang áp dụng' : 'Bản thảo'}
                                </span>
                            </div>

                            <div className="h-4 w-px bg-slate-200 hidden sm:block" />

                            <div className="flex items-center gap-2">
                                <span
                                    className={`inline-flex items-center gap-1.5 text-sm font-extrabold tabular-nums ${
                                        isScoreValid ? 'text-teal-700' : 'text-rose-600'
                                    }`}
                                >
                                    {isScoreValid ? <CheckCircleOutlined /> : <WarningOutlined />}
                                    <span>{totalScore.toFixed(2)} / 10.00đ</span>
                                </span>
                                {!isScoreValid && (
                                    <Tag color="error" className="m-0 text-[11px] font-semibold">
                                        Lệch {(totalScore - 10).toFixed(2)}đ
                                    </Tag>
                                )}
                                <span className="text-xs text-slate-500">
                                    ({formCategories.length} nhóm · {totalCriteriaCount} tiêu chí)
                                </span>
                            </div>

                            {isDirty && (
                                <Tag icon={<WarningOutlined />} color="warning" className="m-0 font-semibold">
                                    Chưa lưu thay đổi
                                </Tag>
                            )}
                        </div>

                        <div className="flex gap-2 flex-wrap items-center">
                            <AuthorizedAction feature="rubric-config" action="manage">
                                <Button
                                    icon={<PlusOutlined />}
                                    onClick={handleAddCategory}
                                >
                                    Thêm nhóm
                                </Button>
                            </AuthorizedAction>
                            <AuthorizedAction feature="rubric-config" action="manage">
                                <Button
                                    icon={<ReloadOutlined />}
                                    onClick={() => confirmDiscardIfDirty(
                                        () => handleRestoreDefaultRubric(activeRubricId),
                                        'Khôi phục mẫu chuẩn sẽ ghi đè các thay đổi Rubric chưa lưu hiện tại. Bạn có chắc chắn?'
                                    )}
                                >
                                    Khôi phục chuẩn
                                </Button>
                            </AuthorizedAction>
                            <AuthorizedAction feature="rubric-config" action="manage">
                                <Button
                                    type="primary"
                                    icon={<SaveOutlined />}
                                    onClick={handleSaveRubric}
                                    loading={saving}
                                >
                                    {saving ? 'Đang lưu...' : isDirty ? 'Lưu Rubric (*)' : 'Lưu Rubric'}
                                </Button>
                            </AuthorizedAction>
                        </div>
                    </div>

                    {/* Rubric Metadata inputs */}
                    <div className="bg-white border border-slate-200 rounded-xl p-4 mb-4">
                        <div className="grid grid-cols-1 lg:grid-cols-5 gap-3">
                            <div className="lg:col-span-2">
                                <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                                    Tên Barem / Phiên bản
                                </label>
                                <input
                                    type="text"
                                    className="input-field w-full font-semibold"
                                    value={formTitle}
                                    onChange={(e) => setFormTitle(e.target.value)}
                                />
                            </div>
                            <div className="lg:col-span-3">
                                <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                                    Mô tả Quy chế Áp dụng
                                </label>
                                <input
                                    type="text"
                                    className="input-field w-full"
                                    value={formDescription}
                                    onChange={(e) => setFormDescription(e.target.value)}
                                />
                            </div>
                        </div>
                    </div>

                    {saveError && (
                        <div
                            role="alert"
                            className="flex items-center gap-2.5 px-4 py-3 mb-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-semibold"
                        >
                            <ExclamationCircleOutlined className="text-base shrink-0" />
                            <span>{saveError}</span>
                        </div>
                    )}

                    {/* Collapsible Score Level Policy Section */}
                    <section
                        aria-label="Chính sách mức điểm Rubric"
                        className="bg-white border border-slate-200 rounded-xl px-4 py-3 mb-4"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <button
                                type="button"
                                onClick={() => setPolicyExpanded((prev) => !prev)}
                                className="flex items-center gap-2.5 text-left cursor-pointer bg-transparent border-0 p-0"
                                aria-expanded={policyExpanded}
                            >
                                <span className="text-slate-400 text-xs">
                                    {policyExpanded ? <DownOutlined /> : <RightOutlined />}
                                </span>
                                <span className="text-sm font-bold text-slate-800">
                                    Chính sách quy đổi 4 mức điểm
                                </span>
                                {!canEditScoreLevelPolicy && (
                                    <Tag icon={<LockOutlined />} className="m-0 text-[11px]">
                                        Chỉ đọc
                                    </Tag>
                                )}
                            </button>

                            <div className="flex flex-wrap items-center gap-1.5">
                                {SCORE_LEVEL_META.map((level) => {
                                    const lp = formScoreLevelPolicy?.[level.key] || DEFAULT_SCORE_LEVEL_POLICY[level.key];
                                    return (
                                        <span
                                            key={level.key}
                                            className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border"
                                            style={{
                                                color: level.color,
                                                background: level.bg,
                                                borderColor: level.border,
                                            }}
                                        >
                                            {level.label}: {formatPolicyRangeText(level, lp)}
                                        </span>
                                    );
                                })}
                                <Button
                                    size="small"
                                    type="link"
                                    onClick={() => setPolicyExpanded((prev) => !prev)}
                                >
                                    {policyExpanded ? 'Thu gọn' : 'Chỉnh sửa'}
                                </Button>
                            </div>
                        </div>

                        {policyExpanded && (
                            <div className="mt-4 pt-3 border-t border-slate-100 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-xs text-slate-500 m-0">
                                        Biên dưới bao gồm và biên trên không bao gồm (riêng mức Tốt bao gồm 100%). Điểm gợi ý tính theo tỷ lệ phần trăm của điểm tối đa từng tiêu chí.
                                    </p>
                                    {canEditScoreLevelPolicy ? (
                                        <AuthorizedAction feature="rubric-config" action="manage">
                                            <Button
                                                size="small"
                                                icon={<ReloadOutlined />}
                                                onClick={handleResetDefaultPolicy}
                                            >
                                                Khôi phục mặc định
                                            </Button>
                                        </AuthorizedAction>
                                    ) : (
                                        currentRubric && (
                                            <AuthorizedAction feature="rubric-config" action="manage">
                                                <Button
                                                    size="small"
                                                    icon={<CopyOutlined />}
                                                    onClick={() => handleOpenClone(currentRubric)}
                                                >
                                                    Nhân bản phiên bản này
                                                </Button>
                                            </AuthorizedAction>
                                        )
                                    )}
                                </div>

                                {!canEditScoreLevelPolicy && (
                                    <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                                        <InfoCircleOutlined className="text-sky-600 shrink-0" />
                                        <span>
                                            {isUsedInGrading
                                                ? 'Phiên bản Rubric này đã được sử dụng để chấm điểm nên chính sách mức điểm ở chế độ chỉ đọc. Hãy nhân bản sang phiên bản mới nếu cần thay đổi.'
                                                : 'Phiên bản Rubric này đã khóa hoặc đang áp dụng chính thức nên chính sách mức điểm ở chế độ chỉ đọc. Hãy nhân bản sang phiên bản nháp mới để chỉnh sửa.'}
                                        </span>
                                    </div>
                                )}

                                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                            {SCORE_LEVEL_META.map((level) => {
                                const levelPolicy = formScoreLevelPolicy?.[level.key] || DEFAULT_SCORE_LEVEL_POLICY[level.key];
                                return (
                                    <div
                                        key={level.key}
                                        data-testid={`policy-level-${level.key}`}
                                        style={{
                                            border: `1px solid ${level.border}`,
                                            background: level.bg,
                                            borderRadius: 10,
                                            padding: 12,
                                        }}
                                    >
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                                            <span style={{ fontWeight: 700, fontSize: 13.5, color: level.color }}>
                                                {level.label}
                                            </span>
                                            <span style={{ fontSize: 11.5, fontWeight: 600, color: '#334155' }}>
                                                {formatPolicyRangeText(level, levelPolicy)}
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                            <div>
                                                <label
                                                    htmlFor={`policy-${level.key}-min`}
                                                    style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}
                                                >
                                                    Biên dưới (%)
                                                </label>
                                                <input
                                                    id={`policy-${level.key}-min`}
                                                    aria-label={`${level.label} - Biên dưới (%)`}
                                                    type="number"
                                                    className="input-field"
                                                    min="0"
                                                    max="100"
                                                    step="1"
                                                    value={levelPolicy.minPercent ?? ''}
                                                    disabled={!canEditScoreLevelPolicy}
                                                    readOnly={!canEditScoreLevelPolicy}
                                                    onChange={(e) => handleUpdateScoreLevelField(level.key, 'minPercent', e.target.value)}
                                                    style={{ width: '100%', fontSize: 12.5, fontWeight: 600 }}
                                                />
                                            </div>
                                            <div>
                                                <label
                                                    htmlFor={`policy-${level.key}-max`}
                                                    style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}
                                                >
                                                    Biên trên (%)
                                                </label>
                                                <input
                                                    id={`policy-${level.key}-max`}
                                                    aria-label={`${level.label} - Biên trên (%)`}
                                                    type="number"
                                                    className="input-field"
                                                    min="0"
                                                    max="100"
                                                    step="1"
                                                    value={levelPolicy.maxPercent ?? ''}
                                                    disabled={!canEditScoreLevelPolicy}
                                                    readOnly={!canEditScoreLevelPolicy}
                                                    onChange={(e) => handleUpdateScoreLevelField(level.key, 'maxPercent', e.target.value)}
                                                    style={{ width: '100%', fontSize: 12.5, fontWeight: 600 }}
                                                />
                                            </div>
                                            <div>
                                                <label
                                                    htmlFor={`policy-${level.key}-suggested`}
                                                    style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}
                                                >
                                                    Điểm gợi ý (%)
                                                </label>
                                                <input
                                                    id={`policy-${level.key}-suggested`}
                                                    aria-label={`${level.label} - Điểm gợi ý (%)`}
                                                    type="number"
                                                    className="input-field"
                                                    min="0"
                                                    max="100"
                                                    step="1"
                                                    value={levelPolicy.suggestedPercent ?? ''}
                                                    disabled={!canEditScoreLevelPolicy}
                                                    readOnly={!canEditScoreLevelPolicy}
                                                    onChange={(e) => handleUpdateScoreLevelField(level.key, 'suggestedPercent', e.target.value)}
                                                    style={{ width: '100%', fontSize: 12.5, fontWeight: 600 }}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                            </div>
                        )}
                    </section>

                    {/* Groups & Criteria Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <h2 className="text-sm font-bold text-slate-800 m-0">
                            Danh sách tiêu chí đánh giá
                        </h2>
                        <Button
                            size="small"
                            type="text"
                            icon={<SlidersOutlined />}
                            onClick={toggleAllCriteriaExpand}
                        >
                            {areAllCriteriaExpanded ? 'Thu gọn chi tiết' : 'Mở rộng tất cả chi tiết'}
                        </Button>
                    </div>

                    {/* Dynamic Groups Container */}
                    <div className="space-y-4">
                        {formCategories.map((cat, catIdx) => {
                            const catKey = String(cat.id || catIdx);
                            const isCatCollapsed = collapsedCategories.has(catKey);
                            const catSum = round2(
                                (cat.criteria || []).reduce((acc, c) => acc + (Number(c.maxScore) || 0), 0)
                            );
                            const catBalanced = catSum === Number(cat.maxScore);

                            return (
                                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs" key={cat.id || catIdx}>
                                    <div className="bg-slate-50/80 border-b border-slate-200/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                                        <div className="flex items-center gap-2.5 flex-1 min-w-0 sm:min-w-[220px]">
                                            <Button
                                                size="small"
                                                type="text"
                                                icon={isCatCollapsed ? <RightOutlined /> : <DownOutlined />}
                                                onClick={() => toggleCategoryCollapse(catKey)}
                                                aria-label={isCatCollapsed ? 'Mở rộng nhóm tiêu chí' : 'Thu gọn nhóm tiêu chí'}
                                            />
                                            <Tag color="cyan" className="m-0 font-bold shrink-0">
                                                Mục {catIdx + 1}
                                            </Tag>
                                            <input
                                                type="text"
                                                className="input-field min-w-0 flex-1 max-w-[480px] font-semibold text-slate-900 text-sm"
                                                value={cat.name}
                                                onChange={(e) => handleUpdateCategory(catIdx, 'name', e.target.value)}
                                            />
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2.5">
                                            <div className="flex items-center gap-1.5 text-xs">
                                                <span className="text-slate-500">Điểm nhóm:</span>
                                                <input
                                                    type="number"
                                                    className="rubric-score-input"
                                                    step="0.05"
                                                    min="0.05"
                                                    max="10"
                                                    value={cat.maxScore}
                                                    onChange={(e) => handleUpdateCategory(catIdx, 'maxScore', e.target.value)}
                                                    style={{ width: 96, minWidth: 96, height: 30, fontWeight: 700 }}
                                                />
                                                <span className="font-bold text-slate-700">đ</span>
                                            </div>
                                            <Tag color={catBalanced ? 'success' : 'error'} className="m-0 font-semibold">
                                                {catBalanced ? 'Khớp' : `Lệch ${catSum}/${cat.maxScore}đ`}
                                            </Tag>
                                            <Button
                                                size="small"
                                                icon={<PlusOutlined />}
                                                onClick={() => handleAddCriterion(catIdx)}
                                            >
                                                Thêm tiêu chí
                                            </Button>
                                            <Popconfirm
                                                title="Xóa nhóm tiêu chí này?"
                                                onConfirm={() => handleDeleteCategory(catIdx)}
                                                okText="Xóa"
                                                cancelText="Hủy"
                                            >
                                                <Button
                                                    size="small"
                                                    danger
                                                    icon={<DeleteOutlined />}
                                                    aria-label="Xóa nhóm tiêu chí"
                                                    title="Xóa nhóm tiêu chí"
                                                />
                                            </Popconfirm>
                                        </div>
                                    </div>

                                    {/* Criteria rows (Progressive Disclosure) */}
                                    {!isCatCollapsed && (
                                        <div>
                                            {(cat.criteria || []).map((cri, criIdx) => {
                                                const criKey = `${catKey}::${cri.id || criIdx}`;
                                                const isExpanded = expandedCriteriaKeys.has(criKey);
                                                const hasLevels = Boolean(
                                                    (cri.levelGoodDesc ?? cri.descGood)
                                                    || (cri.levelFairDesc ?? cri.descFair)
                                                    || (cri.levelAverageDesc ?? cri.descAverage)
                                                    || (cri.levelPoorDesc ?? cri.descPoor)
                                                );

                                                return (
                                                    <div key={cri.id || criIdx} className="border-b border-slate-100 last:border-b-0">
                                                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 px-4 py-2.5 hover:bg-slate-50/60 transition-colors">
                                                            <span className="w-10 text-xs font-mono font-semibold text-slate-500 shrink-0">
                                                                {catIdx + 1}.{criIdx + 1}
                                                            </span>
                                                            <input
                                                                type="text"
                                                                className="input-field flex-1 min-w-[180px] text-sm font-medium text-slate-800"
                                                                value={cri.label}
                                                                onChange={(e) => handleUpdateCriterion(catIdx, criIdx, 'label', e.target.value)}
                                                                placeholder="Tên tiêu chí"
                                                            />
                                                            <div className="hidden md:flex items-center gap-1 shrink-0">
                                                                {cri.cloCode && (
                                                                    <Tag className="m-0 text-[11px]">{cri.cloCode}</Tag>
                                                                )}
                                                                {hasLevels && (
                                                                    <Tooltip title="Đã cấu hình mô tả 4 mức điểm">
                                                                        <Tag color="blue" className="m-0 text-[11px]">4 mức</Tag>
                                                                    </Tooltip>
                                                                )}
                                                            </div>
                                                            <div className="flex items-center gap-1 shrink-0">
                                                                <input
                                                                    type="number"
                                                                    className="rubric-score-input"
                                                                    step="0.05"
                                                                    min="0.05"
                                                                    max="10"
                                                                    value={cri.maxScore}
                                                                    onChange={(e) => handleUpdateCriterion(catIdx, criIdx, 'maxScore', e.target.value)}
                                                                    style={{ width: 96, minWidth: 96, height: 30, fontSize: 13, fontWeight: 700 }}
                                                                />
                                                                <span className="text-xs font-semibold text-slate-600">đ</span>
                                                            </div>
                                                            <Button
                                                                size="small"
                                                                type={isExpanded ? 'primary' : 'text'}
                                                                ghost={isExpanded}
                                                                icon={<SlidersOutlined />}
                                                                onClick={() => toggleCriterionExpand(criKey)}
                                                            >
                                                                Chi tiết
                                                            </Button>
                                                            <Button
                                                                size="small"
                                                                type="text"
                                                                danger
                                                                icon={<DeleteOutlined />}
                                                                onClick={() => handleDeleteCriterion(catIdx, criIdx)}
                                                                aria-label="Xóa tiêu chí"
                                                                title="Xóa tiêu chí"
                                                            />
                                                        </div>

                                                        {isExpanded && (
                                                            <div className="bg-slate-50/70 px-4 py-3 border-t border-slate-100 space-y-3">
                                                                <div className="grid grid-cols-1 lg:grid-cols-4 gap-2.5">
                                                                    <div>
                                                                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                                                            Chuẩn CLO (tùy chọn)
                                                                        </label>
                                                                        <input
                                                                            type="text"
                                                                            className="input-field w-full text-xs"
                                                                            value={cri.cloCode || ''}
                                                                            onChange={(e) => handleUpdateCriterion(catIdx, criIdx, 'cloCode', e.target.value)}
                                                                            placeholder="Ví dụ: CLO1"
                                                                        />
                                                                    </div>
                                                                    <div className="lg:col-span-3">
                                                                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                                                            Hướng dẫn chấm điểm cho giám khảo
                                                                        </label>
                                                                        <input
                                                                            type="text"
                                                                            className="input-field w-full text-xs text-slate-600"
                                                                            value={cri.description || ''}
                                                                            onChange={(e) => handleUpdateCriterion(catIdx, criIdx, 'description', e.target.value)}
                                                                            placeholder="Mô tả nội dung đánh giá chi tiết..."
                                                                        />
                                                                    </div>
                                                                </div>

                                                                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
                                                                    <div>
                                                                        <span style={{ fontSize: 11, fontWeight: 700, color: '#16a34a', display: 'block', marginBottom: 3 }}>
                                                                            {`Tốt (${formScoreLevelPolicy.good.minPercent}-${formScoreLevelPolicy.good.maxPercent}%):`}
                                                                        </span>
                                                                        <input
                                                                            type="text"
                                                                            className="input-field w-full text-xs"
                                                                            aria-label="Mức Tốt"
                                                                            value={cri.levelGoodDesc ?? cri.descGood ?? ''}
                                                                            onChange={(e) => handleUpdateCriterion(catIdx, criIdx, 'levelGoodDesc', e.target.value)}
                                                                            placeholder="Mức Tốt"
                                                                        />
                                                                    </div>
                                                                    <div>
                                                                        <span style={{ fontSize: 11, fontWeight: 700, color: '#0284c7', display: 'block', marginBottom: 3 }}>
                                                                            {`Khá (${formScoreLevelPolicy.fair.minPercent}-<${formScoreLevelPolicy.fair.maxPercent}%):`}
                                                                        </span>
                                                                        <input
                                                                            type="text"
                                                                            className="input-field w-full text-xs"
                                                                            aria-label="Mức Khá"
                                                                            value={cri.levelFairDesc ?? cri.descFair ?? ''}
                                                                            onChange={(e) => handleUpdateCriterion(catIdx, criIdx, 'levelFairDesc', e.target.value)}
                                                                            placeholder="Mức Khá"
                                                                        />
                                                                    </div>
                                                                    <div>
                                                                        <span style={{ fontSize: 11, fontWeight: 700, color: '#d97706', display: 'block', marginBottom: 3 }}>
                                                                            {`Trung bình (${formScoreLevelPolicy.average.minPercent}-<${formScoreLevelPolicy.average.maxPercent}%):`}
                                                                        </span>
                                                                        <input
                                                                            type="text"
                                                                            className="input-field w-full text-xs"
                                                                            aria-label="Mức Trung bình"
                                                                            value={cri.levelAverageDesc ?? cri.descAverage ?? ''}
                                                                            onChange={(e) => handleUpdateCriterion(catIdx, criIdx, 'levelAverageDesc', e.target.value)}
                                                                            placeholder="Mức TB"
                                                                        />
                                                                    </div>
                                                                    <div>
                                                                        <span style={{ fontSize: 11, fontWeight: 700, color: '#dc2626', display: 'block', marginBottom: 3 }}>
                                                                            {`Kém (${formScoreLevelPolicy.poor.minPercent}-<${formScoreLevelPolicy.poor.maxPercent}%):`}
                                                                        </span>
                                                                        <input
                                                                            type="text"
                                                                            className="input-field w-full text-xs"
                                                                            aria-label="Mức Kém"
                                                                            value={cri.levelPoorDesc ?? cri.descPoor ?? ''}
                                                                            onChange={(e) => handleUpdateCriterion(catIdx, criIdx, 'levelPoorDesc', e.target.value)}
                                                                            placeholder="Mức Kém"
                                                                        />
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
                    </QueryPanel>
                </QueryPanel>
            )}

            {/* TAB 2: LỊCH SỬ PHIÊN BẢN */}
            {activeTab === 'history' && (
                <QueryPanel query={versionsQuery}>
                    <div className="card" style={{ padding: 20 }}>
                    <div className="flex flex-wrap justify-between items-center gap-2 mb-4">
                        <h3 className="h3">Nhật Ký Phiên Bản & Ban Hành Rubric</h3>
                        <span className="meta">{versions.length} phiên bản trong cơ sở dữ liệu</span>
                    </div>

                    <div className="table-container">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Phiên bản</th>
                                    <th>Tên Barem</th>
                                    <th>Mô tả / Căn cứ</th>
                                    <th style={{ textAlign: 'center' }}>Nhóm & Tiêu chí</th>
                                    <th>Trạng thái</th>
                                    <th>Ngày cập nhật</th>
                                    <th style={{ textAlign: 'right' }}>Thao tác</th>
                                </tr>
                            </thead>
                            <tbody>
                                {versions.map((ver) => (
                                    <tr key={ver.id}>
                                        <td>
                                            <span className="num" style={{ fontWeight: 800, color: 'var(--accent)' }}>
                                                {ver.version.toUpperCase()}
                                            </span>
                                        </td>
                                        <td>
                                            <strong>{ver.title}</strong>
                                        </td>
                                        <td style={{ fontSize: 12.5, color: 'var(--muted)', maxWidth: 300 }}>
                                            {ver.description || 'Theo quy chế đào tạo hiện hành'}
                                        </td>
                                        <td style={{ textAlign: 'center' }}>
                                            <span className="badge badge-approved">
                                                {ver.categoryCount || ver.categories?.length || 4} nhóm · {ver.criteriaCount || 14} mục
                                            </span>
                                        </td>
                                        <td>
                                            {ver.isActive ? (
                                                <span className="status-badge" style={{ background: 'var(--success-soft)', color: 'var(--success)' }}>
                                                    Đang áp dụng
                                                </span>
                                            ) : ver.status === 'ARCHIVED' ? (
                                                <span className="status-badge" style={{ background: '#F1F5F9', color: 'var(--muted)' }}>
                                                    Lưu trữ
                                                </span>
                                            ) : (
                                                <span className="status-badge" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}>
                                                    Bản thảo
                                                </span>
                                            )}
                                        </td>
                                        <td style={{ fontSize: 12, color: 'var(--muted)' }}>
                                            {ver.updatedAt ? new Date(ver.updatedAt).toLocaleDateString('vi-VN') : '—'}
                                        </td>
                                        <td style={{ textAlign: 'right' }}>
                                            <div className="flex gap-1.5 justify-end flex-wrap">
                                                <Button
                                                    size="small"
                                                    icon={<EditOutlined />}
                                                    onClick={() => {
                                                        if (ver.id === activeRubricId) {
                                                            setActiveTab('rubric');
                                                            return;
                                                        }
                                                        confirmDiscardIfDirty(() => {
                                                            lastLoadedRubricIdRef.current = null;
                                                            setActiveRubricId(ver.id);
                                                            setActiveTab('rubric');
                                                        });
                                                    }}
                                                >
                                                    Xem / Sửa
                                                </Button>
                                                <Button
                                                    size="small"
                                                    icon={<CopyOutlined />}
                                                    onClick={() => handleOpenClone(ver)}
                                                >
                                                    Nhân bản
                                                </Button>
                                                {!ver.isLocked && (
                                                    <AuthorizedAction feature="rubric-config" action="lock">
                                                        <Button
                                                            size="small"
                                                            type="primary"
                                                            icon={<LockOutlined />}
                                                            onClick={() => handleLockRubric(ver.id)}
                                                        >
                                                            Khóa cho học kỳ
                                                        </Button>
                                                    </AuthorizedAction>
                                                )}
                                                {!ver.isActive && (
                                                    <Button
                                                        size="small"
                                                        icon={<CheckOutlined />}
                                                        onClick={() => handleActivate(ver.id)}
                                                    >
                                                        Kích hoạt
                                                    </Button>
                                                )}
                                                {!ver.isActive && (
                                                    <Popconfirm
                                                        title="Bạn có chắc chắn muốn xóa bản ghi này?"
                                                        onConfirm={() => handleDelete(ver.id)}
                                                        okText="Xóa"
                                                        cancelText="Hủy"
                                                    >
                                                        <Button
                                                            size="small"
                                                            danger
                                                            icon={<DeleteOutlined />}
                                                        >
                                                            Xóa
                                                        </Button>
                                                    </Popconfirm>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
                </QueryPanel>
            )}

            {/* LOCK RUBRIC FOR SEMESTER MODAL */}
            <Modal
                title="Kích hoạt & Khóa Rubric cho Học kỳ"
                open={lockModalOpen}
                onCancel={() => setLockModalOpen(false)}
                onOk={handleConfirmLockRubric}
                confirmLoading={locking}
                okText="Xác nhận khóa Rubric"
                cancelText="Hủy"
            >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 10 }}>
                    <div style={{ fontSize: 13, color: '#334155', lineHeight: 1.5 }}>
                        Thao tác này sẽ gắn và khóa phiên bản Rubric chuẩn <strong>10.0đ</strong> cho học kỳ được chọn (<code>POST /api/rubrics/:id/lock</code>) để mở quyền lập lịch và chấm điểm Hội đồng bảo vệ.
                    </div>
                    <div>
                        <label style={{ fontSize: 13, fontWeight: 600, display: 'block', marginBottom: 6 }}>
                            Chọn học kỳ áp dụng:
                        </label>
                        <Select
                            style={{ width: '100%' }}
                            placeholder="Chọn học kỳ cần khóa Rubric..."
                            value={lockSemesterId}
                            onChange={(val) => setLockSemesterId(val)}
                            loading={semestersQuery.isLoading}
                            options={semesters.map((s) => ({
                                value: s.id,
                                label: `${formatSemesterLabel(s)}${s.isActive || s.status === 'ACTIVE' ? ' (Đang hoạt động)' : ''}`,
                            }))}
                        />
                    </div>
                </div>
            </Modal>

            {/* CLONE MODAL */}
            <Modal
                title="Nhân bản Barem Rubric mới"
                open={cloneModalOpen}
                onCancel={() => setCloneModalOpen(false)}
                onOk={handleCloneSubmit}
                confirmLoading={cloning}
                okText="Nhân bản & Chỉnh sửa"
                cancelText="Hủy"
            >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 10 }}>
                    <div>
                        <label style={{ fontSize: 13, fontWeight: 600, display: 'block', marginBottom: 6 }}>
                            Mã phiên bản mới (ví dụ: v2.5, v3.0):
                        </label>
                        <input
                            type="text"
                            className="input-field"
                            value={cloneVersionName}
                            onChange={(e) => setCloneVersionName(e.target.value)}
                            style={{ width: '100%' }}
                        />
                    </div>
                    <div>
                        <label style={{ fontSize: 13, fontWeight: 600, display: 'block', marginBottom: 6 }}>
                            Tên Barem mới:
                        </label>
                        <input
                            type="text"
                            className="input-field"
                            value={cloneTitle}
                            onChange={(e) => setCloneTitle(e.target.value)}
                            style={{ width: '100%' }}
                        />
                    </div>
                    <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: '10px 12px' }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 6 }}>
                            Chính sách mức điểm kế thừa từ phiên bản gốc:
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                            {SCORE_LEVEL_META.map((level) => (
                                <div key={level.key} style={{ color: level.color, fontWeight: 600 }}>
                                    {level.label}: {formatPolicyRangeText(level, cloneSourcePolicy?.[level.key])}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </Modal>
        </div>
    );
}
