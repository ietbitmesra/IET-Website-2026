export default function PaginationBar({
    pagination,
    onPageChange,
    onLimitChange,
    loading = false,
    showLimitSelector = true,
}) {
    if (!pagination || pagination.total === 0) return null;

    const { page, limit, total, totalPages, hasPrev, hasNext } = pagination;
    const startItem = (page - 1) * limit + 1;
    const endItem = Math.min(page * limit, total);

    return (
        <div className="admin-pagination-bar" role="navigation" aria-label="Pagination">
            <div className="admin-pagination-summary">
                Showing <strong>{startItem}</strong>–<strong>{endItem}</strong> of <strong>{total}</strong>
            </div>

            <div className="admin-pagination-controls">
                {showLimitSelector && typeof onLimitChange === 'function' && (
                    <label className="admin-pagination-size">
                        <span>Per page</span>
                        <select
                            className="admin-input admin-pagination-select"
                            value={limit}
                            onChange={(e) => onLimitChange(Number(e.target.value))}
                            disabled={loading}
                            aria-label="Rows per page"
                        >
                            <option value={25}>25</option>
                            <option value={50}>50</option>
                            <option value={100}>100</option>
                        </select>
                    </label>
                )}

                <button
                    type="button"
                    className="refresh-btn admin-page-btn"
                    onClick={() => onPageChange(page - 1)}
                    disabled={loading || !hasPrev}
                >
                    ← Prev
                </button>
                <span className="admin-pagination-page">
                    Page <strong>{page}</strong> / {totalPages}
                </span>
                <button
                    type="button"
                    className="refresh-btn admin-page-btn"
                    onClick={() => onPageChange(page + 1)}
                    disabled={loading || !hasNext}
                >
                    Next →
                </button>
            </div>
        </div>
    );
}
