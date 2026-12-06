import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert } from 'antd';
import { ArrowLeftOutlined, MailOutlined } from '@ant-design/icons';

function ForgotPasswordPage() {
    const navigate = useNavigate();
    const [submittedEmail, setSubmittedEmail] = useState('');
    const [emailInput, setEmailInput] = useState('');

    return (
        <div className="bg-background-light dark:bg-background-dark font-display min-h-screen flex flex-col overflow-x-hidden">
            <style>
                {`
                .tech-pattern {
                    background-image: radial-gradient(circle at 2px 2px, #00336615 1px, transparent 0);
                    background-size: 32px 32px;
                }
                `}
            </style>
            <main className="flex-grow flex items-center justify-center px-3 sm:px-4 py-8 sm:py-12 tech-pattern relative overflow-hidden">
                {/* Abstract Decoration */}
                <div className="absolute inset-0 overflow-hidden pointer-events-none opacity-30">
                    <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-primary/10 blur-3xl"></div>
                    <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-primary/10 blur-3xl"></div>
                </div>
                
                <div className="max-w-[480px] w-full flex flex-col gap-6 sm:gap-8 bg-white dark:bg-slate-900 p-5 sm:p-8 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800 relative z-10">
                    {/* Logo and Title Section */}
                    <div className="flex flex-col items-center gap-6 text-center">
                        <div className="flex flex-col items-center gap-3 text-primary dark:text-slate-100">
                            <div className="size-12 flex items-center justify-center bg-primary rounded-lg text-white mb-2 shadow-lg shadow-primary/20">
                                <svg className="size-8" fill="none" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
                                    <g clipPath="url(#clip0_6_330)">
                                        <path clipRule="evenodd" d="M24 0.757355L47.2426 24L24 47.2426L0.757355 24L24 0.757355ZM21 35.7574V12.2426L9.24264 24L21 35.7574Z" fill="currentColor" fillRule="evenodd"></path>
                                    </g>
                                    <defs>
                                        <clipPath id="clip0_6_330"><rect fill="white" height="48" width="48"></rect></clipPath>
                                    </defs>
                                </svg>
                            </div>
                            <h1 className="text-2xl font-bold leading-tight tracking-tight text-primary">Viện Công nghệ Số</h1>
                        </div>
                        <div className="space-y-2">
                            <h2 className="text-slate-900 dark:text-slate-100 text-2xl font-bold">Quên mật khẩu</h2>
                            <p className="text-slate-600 dark:text-slate-300 text-sm leading-relaxed">
                                Nhập email để nhận hướng dẫn khôi phục mật khẩu
                            </p>
                        </div>
                    </div>
                    {/* Form Section */}
                    <form
                        className="flex flex-col gap-5"
                        onSubmit={(e) => {
                            e.preventDefault();
                            setSubmittedEmail(emailInput.trim());
                        }}
                    >
                        {submittedEmail && (
                            <Alert
                                type="info"
                                showIcon
                                title="Hỗ trợ khôi phục mật khẩu"
                                description={`Tính năng gửi email tự động cho ${submittedEmail} chưa được kích hoạt. Vui lòng liên hệ Giáo vụ hoặc Quản trị viên Viện Công nghệ Số để được cấp lại mật khẩu.`}
                            />
                        )}
                        <div className="flex flex-col gap-2">
                            <label htmlFor="forgot-email" className="text-slate-700 dark:text-slate-300 text-sm font-semibold">
                                Địa chỉ Email
                            </label>
                            <div className="relative flex items-center">
                                <MailOutlined className="absolute left-3 text-slate-500 text-base pointer-events-none" />
                                <input
                                    id="forgot-email"
                                    value={emailInput}
                                    onChange={(e) => setEmailInput(e.target.value)}
                                    className="w-full pl-10 pr-4 py-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-primary focus:border-transparent transition-all outline-none"
                                    placeholder="example@email.com"
                                    required
                                    type="email"
                                />
                            </div>
                        </div>
                        <button className="w-full h-12 flex items-center justify-center rounded-lg bg-primary text-white text-base font-bold transition-colors hover:bg-primary/90 shadow-lg shadow-primary/20" type="submit">
                            Gửi yêu cầu khôi phục
                        </button>
                    </form>
                    {/* Back Link */}
                    <div className="text-center">
                        <button
                            type="button"
                            className="inline-flex items-center gap-2 min-h-[40px] px-2 bg-transparent border-0 text-primary dark:text-primary/80 text-sm font-semibold hover:underline cursor-pointer"
                            onClick={() => navigate('/login')}
                        >
                            <ArrowLeftOutlined className="text-sm" />
                            Quay lại đăng nhập
                        </button>
                    </div>
                </div>
            </main>
            {/* Footer */}
            <footer className="py-8 px-4 text-center relative z-10">
                <p className="text-slate-500 dark:text-slate-400 text-xs font-semibold uppercase tracking-widest">
                    © 2026 Viện Công nghệ Số. All rights reserved.
                </p>
            </footer>
        </div>
    );
}

export default ForgotPasswordPage;
