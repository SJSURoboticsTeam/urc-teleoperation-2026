import * as React from 'react';
import PropTypes from 'prop-types';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControl from '@mui/material/FormControl';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import OutlinedInput from '@mui/material/OutlinedInput';

function NumberSpinner({
  id: idProp, label, value, onValueChange, min, max, step = 1,
  disabled = false, readOnly = false, required = false, error,
  size = 'medium', name, ...other
}) {
  const generatedId = React.useId();
  const id = idProp || generatedId;
  const [draft, setDraft] = React.useState(null);
  const inputRef = React.useRef(null);
  const inputValue = draft ?? String(value ?? '');
  const parsedValue = inputValue.trim() === '' ? NaN : Number(inputValue);
  const clamp = (number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, number));

  const publishValue = (number) => {
    if (number !== value) onValueChange?.(number);
  };

  // Keep partial text local (such as "-" or "1."); only send finite, in-range
  // numbers to the parent, which immediately forwards antenna settings.
  const handleChange = (event) => {
    const text = event.target.value;
    setDraft(text);
    const number = text.trim() === '' ? NaN : Number(text);
    if (Number.isFinite(number) && clamp(number) === number) publishValue(number);
  };

  const commitDraft = () => {
    if (Number.isFinite(parsedValue)) publishValue(clamp(parsedValue));
    setDraft(null);
  };

  const changeValue = (direction) => {
    if (disabled || readOnly) return;
    const current = Number.isFinite(parsedValue) ? parsedValue : (value ?? 0);
    // Round arithmetic noise from decimal steps before applying the bounds.
    const next = clamp(Number((current + direction * step).toPrecision(15)));
    setDraft(String(next));
    publishValue(next);
    inputRef.current?.focus();
  };

  const handleKeyDown = (event) => {
    if (disabled || readOnly) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      changeValue(event.key === 'ArrowUp' ? 1 : -1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      commitDraft();
    } else if (event.key === 'Escape') {
      setDraft(null);
    }
  };

  return (
    <FormControl
      {...other}
      size={size}
      disabled={disabled}
      required={required}
      error={error}
      variant="outlined"
      sx={{
        '& .MuiButton-root': {
          borderColor: 'divider', minWidth: 0, bgcolor: 'action.hover',
          '&:not(.Mui-disabled)': { color: 'text.primary' },
        },
        ...other.sx,
      }}
    >
      <Box sx={{ display: 'flex' }}>
        <Button
          type="button"
          variant="outlined"
          aria-label="Decrease"
          aria-controls={id}
          size={size}
          disabled={disabled || readOnly || (min !== undefined && parsedValue <= min)}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => changeValue(-1)}
          sx={{ borderTopRightRadius: 0, borderBottomRightRadius: 0, borderRight: 0,
            '&.Mui-disabled': { borderRight: 0 } }}
        >
          <RemoveIcon fontSize={size} />
        </Button>
        <OutlinedInput
          id={id}
          name={name}
          inputRef={inputRef}
          value={inputValue}
          readOnly={readOnly}
          onChange={handleChange}
          onBlur={commitDraft}
          onKeyDown={handleKeyDown}
          slotProps={{ input: {
            role: 'spinbutton', inputMode: 'decimal',
            'aria-label': typeof label === 'string' ? label : undefined,
            'aria-valuemin': min, 'aria-valuemax': max,
            'aria-valuenow': Number.isFinite(parsedValue) ? parsedValue : undefined,
            size: Math.max(String(min ?? '').length, inputValue.length, 1) + 1,
            sx: { textAlign: 'center' },
          } }}
          sx={{ pr: 0, borderRadius: 0, flex: 1 }}
        />
        <Button
          type="button"
          variant="outlined"
          aria-label="Increase"
          aria-controls={id}
          size={size}
          disabled={disabled || readOnly || (max !== undefined && parsedValue >= max)}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => changeValue(1)}
          sx={{ borderTopLeftRadius: 0, borderBottomLeftRadius: 0, borderLeft: 0,
            '&.Mui-disabled': { borderLeft: 0 } }}
        >
          <AddIcon fontSize={size} />
        </Button>
      </Box>
    </FormControl>
  );
}

NumberSpinner.propTypes = {
  id: PropTypes.string,
  label: PropTypes.node,
  value: PropTypes.number,
  onValueChange: PropTypes.func,
  min: PropTypes.number,
  max: PropTypes.number,
  step: PropTypes.number,
  disabled: PropTypes.bool,
  readOnly: PropTypes.bool,
  required: PropTypes.bool,
  error: PropTypes.bool,
  name: PropTypes.string,
  size: PropTypes.oneOf(['medium', 'small']),
};

export default NumberSpinner;
