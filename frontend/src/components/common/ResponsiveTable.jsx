import React from 'react';
import { Checkbox, Empty, Pagination, Spin, Table } from 'antd';
import useMobileViewport from '../../hooks/useMobileViewport';

function resolveRowKey(record, rowKey, index) {
    if (typeof rowKey === 'function') return rowKey(record);
    if (typeof rowKey === 'string' && record && record[rowKey] !== undefined) {
        return record[rowKey];
    }
    return record?.id ?? record?.key ?? index;
}

/**
 * ResponsiveTable
 * - Desktop / Tablet (>= 768px): AntD <Table> chuẩn với mặc định scroll={{ x: 'max-content' }}.
 * - Mobile (< 768px): Nếu có `mobileCardRender(record, { key, index, selected, checkbox })`
 *   thì tự động chuyển sang danh sách Card dễ đọc, dễ chạm bằng 1 tay.
 */
export default function ResponsiveTable({
    dataSource = [],
    columns = [],
    rowKey = 'id',
    loading = false,
    pagination,
    scroll,
    rowSelection,
    mobileCardRender,
    mobileEmptyText = 'Không có dữ liệu',
    mobileContainerClassName = 'space-y-3',
    size,
    ...restProps
}) {
    const { isMobile } = useMobileViewport();

    if (isMobile && typeof mobileCardRender === 'function') {
        const list = Array.isArray(dataSource) ? dataSource : [];
        const selectedSet = new Set(rowSelection?.selectedRowKeys || []);

        const currentPage = pagination && typeof pagination === 'object' ? (pagination.current || 1) : 1;
        const pageSize = pagination && typeof pagination === 'object' ? (pagination.pageSize || 10) : list.length || 10;
        const pagedItems = pagination && typeof pagination === 'object' && list.length > pageSize
            ? list.slice((currentPage - 1) * pageSize, currentPage * pageSize)
            : list;

        const handleToggleSelect = (key, record, checked) => {
            if (!rowSelection?.onChange) return;
            const nextKeys = checked
                ? Array.from(new Set([...(rowSelection.selectedRowKeys || []), key]))
                : (rowSelection.selectedRowKeys || []).filter((k) => k !== key);
            const nextRows = list.filter((item, idx) => nextKeys.includes(resolveRowKey(item, rowKey, idx)));
            rowSelection.onChange(nextKeys, nextRows);
        };

        return (
            <Spin spinning={Boolean(loading)}>
                {pagedItems.length === 0 ? (
                    <div className="py-8 bg-white rounded-xl border border-slate-200/80">
                        <Empty description={mobileEmptyText} />
                    </div>
                ) : (
                    <div className={mobileContainerClassName}>
                        {pagedItems.map((record, index) => {
                            const key = resolveRowKey(record, rowKey, index);
                            const checkboxProps = rowSelection?.getCheckboxProps ? rowSelection.getCheckboxProps(record) : {};
                            const isSelected = selectedSet.has(key);
                            const checkboxNode = rowSelection ? (
                                <Checkbox
                                    checked={isSelected}
                                    disabled={checkboxProps?.disabled}
                                    onChange={(e) => handleToggleSelect(key, record, e.target.checked)}
                                    aria-label="Chọn dòng"
                                />
                            ) : null;

                            return (
                                <div
                                    key={key}
                                    className={`rounded-xl border bg-white p-3.5 shadow-2xs transition-colors ${
                                        isSelected ? 'border-teal-500 bg-teal-50/30' : 'border-slate-200'
                                    }`}
                                >
                                    {mobileCardRender(record, {
                                        key,
                                        index,
                                        selected: isSelected,
                                        checkbox: checkboxNode,
                                    })}
                                </div>
                            );
                        })}

                        {pagination && typeof pagination === 'object' && list.length > pageSize && (
                            <div className="flex justify-center pt-2">
                                <Pagination
                                    simple
                                    current={currentPage}
                                    pageSize={pageSize}
                                    total={pagination.total ?? list.length}
                                    onChange={(page, nextSize) => pagination.onChange?.(page, nextSize)}
                                />
                            </div>
                        )}
                    </div>
                )}
            </Spin>
        );
    }

    const mergedScroll = scroll
        ? { x: scroll.x ?? 'max-content', ...scroll }
        : { x: 'max-content' };

    return (
        <Table
            dataSource={dataSource}
            columns={columns}
            rowKey={rowKey}
            loading={loading}
            pagination={pagination}
            scroll={mergedScroll}
            rowSelection={rowSelection}
            size={size || (isMobile ? 'small' : undefined)}
            {...restProps}
        />
    );
}

