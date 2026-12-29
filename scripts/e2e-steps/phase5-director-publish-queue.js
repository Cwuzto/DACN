const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

(async () => {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'Role-Director',
        phase: 'Phase 5b - Publish Defense Results (PublicationQueue)',
    });

    const notes = [];
    let published = false;
    let resultingStatus = 'UNKNOWN';
    let studentFoundInPreview = false;
    let studentScoreInPreview = '';

    try {
        console.log('1. Logging in as luanhnt@tdmu.edu.vn...');
        await loginViaUI(page, 'luanhnt@tdmu.edu.vn', 'GV004');
        notes.push(`Logged in, redirected to ${page.url()}`);

        console.log('2. Navigating to /lecturer/institute?tab=decisions...');
        await page.goto(`${BASE_URL}/lecturer/institute?tab=decisions`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1500);
        tracker.uiFindings.push(...(await auditPageUI(page, 'institute-decisions')));

        // Check if "Công bố & Phát hành" KPI card is visible and click it to open PublicationQueue (tab=publish)
        const publishKpiCard = page.getByText('Công bố & Phát hành', { exact: false }).first();
        if (await publishKpiCard.isVisible().catch(() => false)) {
            console.log('3. Clicking "Công bố & Phát hành" KPI card...');
            await publishKpiCard.click();
            await page.waitForTimeout(1500);
        } else {
            console.log('3. KPI card not found, navigating directly to /lecturer/institute?tab=publish...');
            await page.goto(`${BASE_URL}/lecturer/institute?tab=publish`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(1500);
        }

        tracker.uiFindings.push(...(await auditPageUI(page, 'institute-publish')));
        notes.push(`Active URL after switching to publish queue: ${page.url()}`);

        // Wait for table or content to load
        await page.waitForTimeout(1000);

        // Locate the row for RESULT_PUBLICATION ("Kết quả bảo vệ chính thức")
        const resultRow = page.locator('tr', { hasText: 'Kết quả bảo vệ chính thức' }).first();
        await resultRow.waitFor({ state: 'visible', timeout: 15000 });
        const initialRowText = await resultRow.innerText();
        console.log('Initial RESULT_PUBLICATION row:', initialRowText.replace(/\s+/g, ' '));
        notes.push(`Initial RESULT_PUBLICATION row: ${initialRowText.replace(/\s+/g, ' ')}`);

        const publishBtn = resultRow.getByRole('button', { name: /Công bố kết quả/i });
        const previewBtn = resultRow.getByRole('button', { name: /Xem trước công bố/i });

        if (await publishBtn.isVisible().catch(() => false)) {
            console.log('4. Clicking "Công bố kết quả" button in PublicationQueue...');
            await publishBtn.click();
        } else if (await previewBtn.isVisible().catch(() => false)) {
            console.log('4. "Công bố kết quả" not visible; clicking "Xem trước công bố"...');
            await previewBtn.click();
            notes.push('[BLOCKER/API] Only "Xem trước công bố" was visible instead of "Công bố kết quả".');
        } else {
            throw new Error('Neither "Công bố kết quả" nor "Xem trước công bố" button found in RESULT_PUBLICATION row.');
        }

        // Wait for DefenseResultPublicationModal
        const modal = page.locator('.ant-modal').filter({ hasText: 'Công bố kết quả bảo vệ học kỳ' }).first();
        await modal.waitFor({ state: 'visible', timeout: 10000 });
        await page.waitForTimeout(1500);
        tracker.uiFindings.push(...(await auditPageUI(page, 'publication-modal-open')));

        // Search through pagination in modal table for 2224802010927 (Tạ Gia Bảo)
        const checkModalForStudent = async () => {
            const modalText = await modal.innerText();
            if (modalText.includes('2224802010927') || modalText.includes('Tạ Gia Bảo')) {
                const studentRow = modal.locator('tr', { hasText: '2224802010927' }).first();
                if (await studentRow.isVisible().catch(() => false)) {
                    studentFoundInPreview = true;
                    studentScoreInPreview = (await studentRow.innerText()).replace(/\s+/g, ' ');
                    return true;
                }
            }
            return false;
        };

        await checkModalForStudent();
        if (!studentFoundInPreview) {
            const nextBtns = modal.locator('.ant-pagination-next:not(.ant-pagination-disabled) button');
            let pageGuard = 0;
            while (!studentFoundInPreview && pageGuard < 10 && (await nextBtns.count()) > 0) {
                await nextBtns.first().click();
                await page.waitForTimeout(400);
                await checkModalForStudent();
                pageGuard++;
            }
        }

        console.log('Student found in preview:', studentFoundInPreview, studentScoreInPreview);
        notes.push(`Preview student row (2224802010927): found=${studentFoundInPreview}, row="${studentScoreInPreview}"`);

        // Fill optional note
        const noteInput = modal.locator('input[placeholder*="Công bố chính thức"]');
        if (await noteInput.isVisible().catch(() => false)) {
            await noteInput.fill('Công bố chính thức kết quả bảo vệ học kỳ (E2E Phase 5b)');
        }

        // Click "Ký & công bố"
        const signPublishBtn = modal.getByRole('button', { name: /Ký & công bố/i });
        if (await signPublishBtn.isVisible().catch(() => false)) {
            const isDisabled = await signPublishBtn.isDisabled();
            if (isDisabled) {
                notes.push('[BLOCKER/API] "Ký & công bố" button is disabled in DefenseResultPublicationModal.');
            } else {
                console.log('5. Clicking "Ký & công bố"...');
                await signPublishBtn.click();

                // Wait for modal to close or success toast
                await page.waitForTimeout(2500);
                const modalStillOpen = await modal.isVisible().catch(() => false);
                if (!modalStillOpen) {
                    published = true;
                    console.log('Publication modal closed after submit.');
                } else {
                    const modalErr = await modal.locator('.ant-alert-error, .ant-message-error').innerText().catch(() => '');
                    notes.push(`Modal remained open after clicking "Ký & công bố". Error text: ${modalErr}`);
                }
            }
        } else {
            notes.push('[BLOCKER/API] "Ký & công bố" button not visible in modal.');
        }

        // Reload / wait for queue refresh and verify status
        await page.waitForTimeout(1500);
        const updatedRow = page.locator('tr', { hasText: 'Kết quả bảo vệ chính thức' }).first();
        if (await updatedRow.isVisible().catch(() => false)) {
            const updatedText = (await updatedRow.innerText()).replace(/\s+/g, ' ');
            console.log('Updated RESULT_PUBLICATION row:', updatedText);
            notes.push(`Updated RESULT_PUBLICATION row: ${updatedText}`);
            if (updatedText.includes('Đã công bố')) {
                resultingStatus = 'PUBLISHED (Đã công bố)';
                published = true;
            } else {
                resultingStatus = updatedText;
            }
        }

        tracker.uiFindings.push(...(await auditPageUI(page, 'institute-publish-after')));
    } catch (err) {
        console.error('Error in Phase 5b:', err);
        notes.push(`[BLOCKER/API] Uncaught error: ${err.message}`);
    } finally {
        recordPhaseReport({
            roleName: tracker.roleName,
            phase: tracker.phase,
            published,
            resultingStatus,
            studentFoundInPreview,
            studentScoreInPreview,
            notes,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        });
        await browser.close();
    }
})();
