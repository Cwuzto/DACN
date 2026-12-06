import { useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Card, Result, Tabs } from 'antd';
import {
    ArrowLeftOutlined,
    DesktopOutlined,
    ExportOutlined,
    FileTextOutlined,
    GlobalOutlined,
    LayoutOutlined,
    LinkOutlined,
    NotificationOutlined,
} from '@ant-design/icons';
import AnnouncementManagementPage from './AnnouncementManagementPage';
import ConfigurationStudioTab from './portal/ConfigurationStudioTab';
import PortalResourceListTab from './portal/PortalResourceListTab';
import PageHeader from '../../components/common/PageHeader';
import useMobileViewport from '../../hooks/useMobileViewport';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { canPerformFeatureAction, getEffectivePermissions } from '../../auth/policyEvaluator';
import { getRoleHomePath } from '../../utils/authRedirect';

const ALL_PORTAL_TABS = [
    { key: 'ANNOUNCEMENTS', label: 'Bản tin công khai', icon: <NotificationOutlined /> },
    { key: 'CONFIGURATION', label: 'Giao diện & Lộ trình', icon: <LayoutOutlined /> },
    { key: 'TEMPLATE', label: 'Tài liệu tải về', icon: <FileTextOutlined /> },
    { key: 'LINK', label: 'Liên kết chân trang', icon: <LinkOutlined /> },
];

export default function PortalContentManagementPage() {
    const navigate = useNavigate();
    const { isCompact } = useMobileViewport();
    const user = useAuthStore((state) => state.user);

    const permissions = useMemo(() => getEffectivePermissions(user), [user]);
    const canViewAnnouncements =
        permissions.has('VIEW_ANNOUNCEMENTS') || permissions.has('PUBLIC_ANNOUNCEMENT_MANAGE');
    const canViewPortalResources =
        permissions.has('VIEW_PORTAL_CONTENT') || permissions.has('PORTAL_CONTENT_MANAGE');
    const canManagePortal = canPerformFeatureAction(user, 'portal-content', 'manage');

    const visibleTabs = useMemo(
        () =>
            ALL_PORTAL_TABS.filter((tab) =>
                tab.key === 'ANNOUNCEMENTS' ? canViewAnnouncements : canViewPortalResources
            ),
        [canViewAnnouncements, canViewPortalResources]
    );

    const [searchParams, setSearchParams] = useSearchParams();
    const requestedTab = searchParams.get('tab');
    const activeTab = useMemo(() => {
        if (requestedTab && visibleTabs.some((t) => t.key === requestedTab)) {
            return requestedTab;
        }
        return visibleTabs[0]?.key || 'ANNOUNCEMENTS';
    }, [requestedTab, visibleTabs]);

    useEffect(() => {
        if (requestedTab && requestedTab !== activeTab && visibleTabs.length > 0) {
            setSearchParams({ tab: activeTab }, { replace: true });
        }
    }, [requestedTab, activeTab, visibleTabs.length, setSearchParams]);

    const scope = queryKeys.scope(user);

    if (isCompact) {
        return (
            <div className="space-y-5">
                <PageHeader
                    icon={<GlobalOutlined />}
                    accent="rose"
                    title="Cổng thông tin"
                    subtitle="Trình biên tập Studio Cổng thông tin dành riêng cho màn hình máy tính."
                />
                <Card className="rounded-2xl border-slate-200/80 shadow-sm">
                    <Result
                        icon={<DesktopOutlined className="text-teal-600" />}
                        title="Khu vực này được tối ưu cho máy tính"
                        subTitle="Tính năng biên tập bản tin, giao diện, lộ trình và xem trước trực tiếp Cổng thông tin không hiển thị trên điện thoại hoặc máy tính bảng. Vui lòng sử dụng màn hình máy tính để thao tác."
                        extra={
                            <div className="flex flex-wrap items-center justify-center gap-2">
                                <Button
                                    icon={<ArrowLeftOutlined />}
                                    onClick={() => navigate(getRoleHomePath(user))}
                                >
                                    Về bảng điều khiển
                                </Button>
                                <Button
                                    type="primary"
                                    icon={<ExportOutlined />}
                                    href="/"
                                    target="_blank"
                                    rel="noreferrer"
                                >
                                    Xem trang Portal
                                </Button>
                            </div>
                        }
                    />
                </Card>
            </div>
        );
    }

    const handleTabChange = (key) => {
        setSearchParams({ tab: key });
    };

    const tabItems = visibleTabs.map((tab) => ({
        key: tab.key,
        label: (
            <span className="inline-flex items-center gap-2">
                {tab.icon}
                <span>{tab.label}</span>
            </span>
        ),
    }));

    return (
        <div className="space-y-5">
            <PageHeader
                icon={<GlobalOutlined />}
                accent="rose"
                title="Cổng thông tin"
                subtitle="Quản lý tập trung bản tin công khai, giao diện trang chủ, lộ trình thực hiện, tài liệu tải về và liên kết chân trang."
                actions={
                    <Button
                        icon={<ExportOutlined />}
                        href="/"
                        target="_blank"
                        rel="noreferrer"
                    >
                        Xem trang Portal
                    </Button>
                }
            />

            <Card className="rounded-2xl border-slate-200/80 shadow-sm">
                <Tabs
                    activeKey={activeTab}
                    onChange={handleTabChange}
                    items={tabItems}
                    className="mb-4"
                />

                {activeTab === 'ANNOUNCEMENTS' && <AnnouncementManagementPage embedded />}
                {activeTab === 'CONFIGURATION' && (
                    <ConfigurationStudioTab scope={scope} canManage={canManagePortal} />
                )}
                {(activeTab === 'TEMPLATE' || activeTab === 'LINK') && (
                    <PortalResourceListTab
                        scope={scope}
                        activeType={activeTab}
                        canManage={canManagePortal}
                    />
                )}
            </Card>
        </div>
    );
}
