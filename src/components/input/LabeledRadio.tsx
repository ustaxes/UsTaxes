import type { ReactElement } from 'react'
import {
  FormControl,
  FormControlLabel,
  FormHelperText,
  FormLabel,
  Grid,
  Radio,
  RadioGroup
} from '@material-ui/core'
import type { FieldValues } from 'react-hook-form'
import { Controller, useFormContext } from 'react-hook-form'
import type { LabeledRadioProps } from './types'
import useStyles from './styles'
import ConditionallyWrap from 'ustaxes/components/ConditionallyWrap'

export function LabeledRadio<A extends FieldValues>(
  props: LabeledRadioProps<A>
): ReactElement {
  const {
    label,
    name,
    values,
    required = false,
    useGrid = true,
    sizes = { xs: 12 }
  } = props

  const classes = useStyles()
  const { control } = useFormContext<A>()

  return (
    <ConditionallyWrap
      condition={useGrid}
      wrapper={(children) => (
        <Grid item {...sizes}>
          {children}
        </Grid>
      )}
    >
      <Controller
        name={name}
        rules={{ required }}
        render={({ field: { value, onChange }, fieldState: { error } }) => (
          <div className={classes.root}>
            <FormControl component="fieldset" error={error !== undefined}>
              <FormLabel>{label}</FormLabel>
              <RadioGroup name={name} value={value} onChange={onChange}>
                {values.map(([rowLabel, rowValue], i) => (
                  <FormControlLabel
                    key={i}
                    value={rowValue}
                    control={<Radio color="primary" />}
                    label={rowLabel}
                  />
                ))}
              </RadioGroup>
              {error !== undefined && (
                <FormHelperText>Make a selection</FormHelperText>
              )}
            </FormControl>
          </div>
        )}
        control={control}
      />
    </ConditionallyWrap>
  )
}
