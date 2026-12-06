/**
 * FilterBar — Unified search/filter container.
 * Wraps filter inputs in a consistent card-like container.
 */

export default function FilterBar({ children, actions }) {
    return (
        <div className="filter-bar-responsive bg-white rounded-xl border border-slate-200 shadow-sm p-3 sm:p-4 mb-4">
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3">
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-3 flex-1 min-w-0">{children}</div>
                {actions && <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">{actions}</div>}
            </div>
        </div>
    );
}
