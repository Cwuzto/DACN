import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../../stores/authStore';
import { getRoleHomePath } from '../../utils/authRedirect';
import { getPublicPortalView } from '../../utils/portalContent';
import { resolveCurrentSemester } from '../../utils/semesterDisplay';
import { resolveSemesterActiveStep } from '../../utils/academicRoadmap';
import { queryKeys } from '../../query/queryKeys';
import { usePublicPortalContent, usePublicDefenseSchedules } from '../../queries/portalQueries';
import { usePublicSemesters } from '../../queries/semesterQueries';
import { usePublicLecturers } from '../../queries/userQueries';
import AuthModal from '../../components/auth/AuthModal';
import PortalHeader from '../../components/portal/PortalHeader';
import PortalHero from '../../components/portal/PortalHero';
import PortalRoadmapSection from '../../components/portal/PortalRoadmapSection';
import PortalLecturersSection from '../../components/portal/PortalLecturersSection';
import PortalTemplatesSection from '../../components/portal/PortalTemplatesSection';
import PortalAnnouncementsSection from '../../components/portal/PortalAnnouncementsSection';
import PortalFooter from '../../components/portal/PortalFooter';
import '../../components/portal/portal-landing.css';

const TRACKED_SECTIONS = ['roadmap', 'lecturers', 'templates', 'announcements'];

function resolveIsRegistrationOpen(semester, activeStep) {
    if (!semester) return false;
    if (activeStep > 1) return false;
    if (semester.registrationOpen === false) return false;
    if (semester.registrationDeadline) {
        const deadline = new Date(semester.registrationDeadline);
        if (!Number.isNaN(deadline.getTime()) && deadline.getTime() < Date.now()) {
            return false;
        }
    }
    return true;
}

export default function HomePage() {
    const navigate = useNavigate();
    const user = useAuthStore((state) => state.user);
    const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

    const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
    const [activeSection, setActiveSection] = useState('');

    // Public Data Queries
    const scope = queryKeys.scope(user);
    const publicPortalQuery = usePublicPortalContent(scope);
    const publicDefenseSchedulesQuery = usePublicDefenseSchedules(scope);
    const publicSemestersQuery = usePublicSemesters(scope);
    const publicLecturersQuery = usePublicLecturers(scope);

    const portalView = useMemo(
        () => getPublicPortalView(publicPortalQuery.data || {}),
        [publicPortalQuery.data],
    );

    const { configuration, linksByGroup, templates, announcements } = portalView;
    const lecturers = useMemo(
        () => (Array.isArray(publicLecturersQuery.data) ? publicLecturersQuery.data : []),
        [publicLecturersQuery.data],
    );

    const currentSemester = useMemo(() => {
        const list = publicSemestersQuery.data;
        if (!Array.isArray(list) || list.length === 0) return null;
        return resolveCurrentSemester(list);
    }, [publicSemestersQuery.data]);

    const activeRoadmapStep = useMemo(() => {
        if (!currentSemester) return 1;
        return resolveSemesterActiveStep(currentSemester);
    }, [currentSemester]);

    const isRegistrationOpen = useMemo(
        () => resolveIsRegistrationOpen(currentSemester, activeRoadmapStep),
        [currentSemester, activeRoadmapStep],
    );

    // Handle ?login=true redirect from /login
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        if (params.get('login') === 'true') {
            setIsLoginModalOpen(true);
            window.history.replaceState({}, document.title, window.location.pathname);
        }
    }, []);

    // Lightweight scrollspy for header active state
    useEffect(() => {
        let ticking = false;
        const onScroll = () => {
            if (ticking) return;
            ticking = true;
            window.requestAnimationFrame(() => {
                const offset = window.scrollY + 120;
                let current = '';
                for (const id of TRACKED_SECTIONS) {
                    const el = document.getElementById(id);
                    if (el && offset >= el.offsetTop) {
                        current = id;
                    }
                }
                setActiveSection(current);
                ticking = false;
            });
        };

        window.addEventListener('scroll', onScroll, { passive: true });
        onScroll();
        return () => window.removeEventListener('scroll', onScroll);
    }, []);

    const handleNavigateSection = useCallback((sectionId) => {
        const normalizedId = sectionId === 'faculty' ? 'lecturers' : sectionId;
        const target = document.getElementById(normalizedId);
        if (!target) return;
        const top = target.getBoundingClientRect().top + window.scrollY - 72;
        window.scrollTo({ top, behavior: 'smooth' });
    }, []);

    const handleEnterWorkspace = useCallback(() => {
        if (!user) {
            setIsLoginModalOpen(true);
            return;
        }
        navigate(getRoleHomePath(user));
    }, [navigate, user]);

    return (
        <div className="portal-landing">
            <PortalHeader
                configuration={configuration}
                isAuthenticated={isAuthenticated}
                user={user}
                activeSection={activeSection}
                onNavigateSection={handleNavigateSection}
                onOpenLogin={() => setIsLoginModalOpen(true)}
                onEnterWorkspace={handleEnterWorkspace}
            />

            <main>
                <PortalHero
                    configuration={configuration}
                    currentSemester={currentSemester}
                    roadmapStages={configuration.roadmapStages}
                    activeStep={activeRoadmapStep}
                    isRegistrationOpen={isRegistrationOpen}
                    lecturers={lecturers}
                    isAuthenticated={isAuthenticated}
                    user={user}
                    onOpenLogin={() => setIsLoginModalOpen(true)}
                    onEnterWorkspace={handleEnterWorkspace}
                    onNavigateSection={handleNavigateSection}
                />

                <PortalRoadmapSection
                    section={configuration.sections.roadmap}
                    stages={configuration.roadmapStages}
                    activeStep={activeRoadmapStep}
                />

                <PortalLecturersSection
                    section={configuration.sections.lecturers}
                    lecturers={lecturers}
                    isLoading={publicLecturersQuery.isLoading}
                    isRegistrationOpen={isRegistrationOpen}
                />

                <PortalTemplatesSection
                    section={configuration.sections.templates}
                    templates={templates}
                />

                <PortalAnnouncementsSection
                    section={configuration.sections.announcements}
                    announcements={announcements}
                    defenseSchedules={publicDefenseSchedulesQuery.data || null}
                />
            </main>

            <PortalFooter
                configuration={configuration}
                linksByGroup={linksByGroup}
                onNavigateSection={handleNavigateSection}
            />

            <AuthModal
                open={isLoginModalOpen}
                onClose={() => setIsLoginModalOpen(false)}
            />
        </div>
    );
}
