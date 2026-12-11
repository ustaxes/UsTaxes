import type { Asset, Information } from 'ustaxes/core/data'
import type { Either } from 'ustaxes/core/util'
import { run } from 'ustaxes/core/util'
import F1040 from './F1040'
import type Form from 'ustaxes/core/irsForms/Form'
import type { F1040Error } from 'ustaxes/forms/errors'
import { validate } from 'ustaxes/forms/F1040Base'

export const create1040 = (
  info: Information,
  assets: Asset<Date>[]
): Either<F1040Error[], [F1040, Form[]]> =>
  // Match the sale-year filter used by this year’s Form 8949.
  run(validate(info, { assets, saleYear: 2021 }))
    .map<[F1040, Form[]]>((info) => {
      const f1040 = new F1040(info, assets)
      return [f1040, f1040.schedules()]
    })
    .value()
