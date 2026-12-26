import { useLayoutEffect, useRef, useState } from 'react';

function ExpandableRubricInput({
    value = '',
    onChange,
    placeholder,
    className = '',
    style,
    'aria-label': ariaLabel,
    disabled = false,
    readOnly = false,
}) {
    const [isFocused, setIsFocused] = useState(false);
    const textareaRef = useRef(null);

    useLayoutEffect(() => {
        const el = textareaRef.current;
        if (!el) return;

        if (isFocused) {
            el.style.height = 'auto';
            el.style.height = `${Math.max(el.scrollHeight + 4, 68)}px`;
        } else {
            el.style.height = style?.height ? String(style.height) : '38px';
            el.scrollTop = 0;
            el.scrollLeft = 0;
        }
    }, [isFocused, value, style?.height]);

    const handleFocus = () => {
        setIsFocused(true);
    };

    const handleBlur = () => {
        setIsFocused(false);
    };

    const mergedStyle = {
        ...style,
        whiteSpace: isFocused ? 'pre-wrap' : 'nowrap',
        overflowX: 'hidden',
        overflowY: isFocused ? 'auto' : 'hidden',
        textOverflow: isFocused ? 'clip' : 'ellipsis',
        wordBreak: isFocused ? 'break-word' : 'normal',
        resize: 'none',
    };

    return (
        <textarea
            ref={textareaRef}
            rows={1}
            className={`input-field rubric-expandable-input ${className}`.trim()}
            value={value ?? ''}
            onChange={onChange}
            onFocus={handleFocus}
            onBlur={handleBlur}
            placeholder={placeholder}
            aria-label={ariaLabel}
            disabled={disabled}
            readOnly={readOnly}
            title={!isFocused && value ? String(value) : undefined}
            style={mergedStyle}
        />
    );
}

export default ExpandableRubricInput;

