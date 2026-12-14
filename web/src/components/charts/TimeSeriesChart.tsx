import { useId } from 'react'

import styles from './TimeSeriesChart.module.css'

export interface ChartPoint {
  /** ISO 8601 timestamp with a time zone. */
  time: string
  /** A null value leaves a visible gap in the line. */
  value: number | null
}

export interface ChartSeries {
  id: string
  label: string
  points: ChartPoint[]
}

interface TimeSeriesChartProps {
  title: string
  unit: string
  series: ChartSeries[]
  description?: string
  /** Supply this for regular measurements whose missing timestamps are omitted. */
  expectedIntervalMs?: number
}

interface ParsedPoint {
  timestamp: number
  value: number | null
}

const WIDTH = 800
const HEIGHT = 320
const LEFT = 58
const RIGHT = 20
const TOP = 18
const BOTTOM = 52
const PLOT_WIDTH = WIDTH - LEFT - RIGHT
const PLOT_HEIGHT = HEIGHT - TOP - BOTTOM
const Y_TICKS = 4

const TIME_TICK = new Intl.DateTimeFormat('hr-HR', {
  day: 'numeric',
  month: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Zagreb',
})

const TIME_FULL = new Intl.DateTimeFormat('hr-HR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Zagreb',
  timeZoneName: 'short',
})

const VALUE = new Intl.NumberFormat('hr-HR', { maximumFractionDigits: 1 })
const SERIES_STYLES = [styles.seriesOne, styles.seriesTwo, styles.seriesThree]

function parsePoints(points: ChartPoint[]): ParsedPoint[] {
  // The chart receives data from several sources. Invalid timestamps and non-finite values must
  // never turn into malformed SVG coordinates; a non-finite value becomes a missing observation.
  return points
    .map(({ time, value }) => ({
      timestamp: Date.parse(time),
      value: value !== null && Number.isFinite(value) ? value : null,
    }))
    .filter(({ timestamp }) => Number.isFinite(timestamp))
    .sort((a, b) => a.timestamp - b.timestamp)
}

function splitSegments(points: ParsedPoint[], expectedIntervalMs?: number): ParsedPoint[][] {
  const segments: ParsedPoint[][] = []
  let current: ParsedPoint[] = []

  for (const point of points) {
    if (point.value === null) {
      if (current.length) segments.push(current)
      current = []
      continue
    }

    const previous = current.at(-1)
    if (
      previous &&
      expectedIntervalMs &&
      expectedIntervalMs > 0 &&
      point.timestamp - previous.timestamp > expectedIntervalMs * 1.5
    ) {
      segments.push(current)
      current = []
    }
    current.push(point)
  }
  if (current.length) segments.push(current)
  return segments
}

/** A small, transport-independent chart for one to three time series. */
export function TimeSeriesChart({
  title,
  unit,
  series,
  description,
  expectedIntervalMs,
}: TimeSeriesChartProps) {
  const id = useId()
  const visible = series.slice(0, 3).map((item) => ({
    ...item,
    points: parsePoints(item.points),
  }))
  const allPoints = visible.flatMap((item) => item.points)
  const observed = allPoints.flatMap((point) => (point.value === null ? [] : [point.value]))

  if (observed.length === 0) {
    return (
      <figure className={styles.figure}>
        <figcaption className={styles.caption}>
          <strong>{title}</strong>
          {description && <span className={styles.description}>{description}</span>}
        </figcaption>
        <p className={styles.empty} role="status">
          Nema mjerenja u odabranom razdoblju.
        </p>
      </figure>
    )
  }

  const timestamps = allPoints.map((point) => point.timestamp)
  const firstTime = timestamps.reduce(
    (minimum, timestamp) => Math.min(minimum, timestamp),
    Infinity,
  )
  const lastTime = timestamps.reduce(
    (maximum, timestamp) => Math.max(maximum, timestamp),
    -Infinity,
  )
  const timeSpan = lastTime - firstTime || 1
  const minimum = observed.reduce((smallest, value) => Math.min(smallest, value), Infinity)
  const maximum = observed.reduce((largest, value) => Math.max(largest, value), -Infinity)
  const padding =
    maximum === minimum ? Math.max(Math.abs(minimum) * 0.1, 1) : (maximum - minimum) * 0.1
  const low = minimum >= 0 ? Math.max(0, minimum - padding) : minimum - padding
  const high = maximum + padding
  const valueSpan = high - low
  const decimals = valueSpan < 0.1 ? 3 : valueSpan < 1 ? 2 : 1
  const axisValue = new Intl.NumberFormat('hr-HR', { maximumFractionDigits: decimals })

  const x = (timestamp: number) => LEFT + ((timestamp - firstTime) / timeSpan) * PLOT_WIDTH
  const y = (value: number) => TOP + (1 - (value - low) / valueSpan) * PLOT_HEIGHT
  const xTicks =
    firstTime === lastTime ? [firstTime] : [firstTime, (firstTime + lastTime) / 2, lastTime]
  const tableTimes = [...new Set(timestamps)].sort((a, b) => a - b)
  const valueByTime = visible.map(
    (item) => new Map(item.points.map((point) => [point.timestamp, point.value])),
  )

  return (
    <figure className={styles.figure}>
      <figcaption className={styles.caption}>
        <strong>{title}</strong>
        {description && <span className={styles.description}>{description}</span>}
      </figcaption>
      <div className={styles.chartViewport} role="region" aria-label={`Graf ${title}`}>
        <svg
          className={styles.chart}
          viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
          role="img"
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-description`}
        >
          <title id={`${id}-title`}>{title}</title>
          <desc id={`${id}-description`}>
            {description ? `${description} ` : ''}Vrijeme je prikazano za Hrvatsku. Praznine
            označavaju sate bez mjerenja. Točne vrijednosti nalaze se u tablici iza grafa.
          </desc>
          {Array.from({ length: Y_TICKS + 1 }, (_, index) => {
            const value = high - (index / Y_TICKS) * valueSpan
            const ordinate = TOP + (index / Y_TICKS) * PLOT_HEIGHT
            return (
              <g key={index}>
                <line
                  className={styles.grid}
                  x1={LEFT}
                  x2={WIDTH - RIGHT}
                  y1={ordinate}
                  y2={ordinate}
                />
                <text className={styles.axisLabel} x={LEFT - 10} y={ordinate + 4} textAnchor="end">
                  {axisValue.format(value)}
                </text>
              </g>
            )
          })}
          {xTicks.map((timestamp, index) => (
            <text
              className={styles.axisLabel}
              key={index}
              x={x(timestamp)}
              y={HEIGHT - 18}
              textAnchor={index === 0 ? 'start' : index === xTicks.length - 1 ? 'end' : 'middle'}
            >
              {TIME_TICK.format(timestamp)}
            </text>
          ))}
          {visible.map((item, index) => {
            const seriesStyle = SERIES_STYLES[index] ?? styles.seriesOne ?? ''
            return (
              <g key={item.id} className={seriesStyle}>
                {splitSegments(item.points, expectedIntervalMs).map((segment, segmentIndex) => (
                  <path
                    key={segmentIndex}
                    className={styles.line}
                    data-series={item.id}
                    d={segment
                      .map((point, pointIndex) => {
                        const value = point.value ?? 0
                        return `${pointIndex === 0 ? 'M' : 'L'} ${x(point.timestamp).toFixed(2)} ${y(value).toFixed(2)}`
                      })
                      .join(' ')}
                  />
                ))}
                {item.points.flatMap((point, pointIndex) =>
                  point.value === null
                    ? []
                    : [
                        <circle
                          key={pointIndex}
                          className={styles.point}
                          cx={x(point.timestamp)}
                          cy={y(point.value)}
                          r={2.5}
                        />,
                      ],
                )}
              </g>
            )
          })}
        </svg>
      </div>
      <div className={styles.footer}>
        <ul className={styles.legend} aria-label="Nizovi na grafu">
          {visible.map((item, index) => (
            <li key={item.id}>
              <span
                className={`${styles.legendLine ?? ''} ${SERIES_STYLES[index] ?? styles.seriesOne ?? ''}`}
              />
              {item.label}
            </li>
          ))}
        </ul>
        <span className={styles.unit}>Jedinica: {unit}</span>
      </div>
      <table className={styles.screenReaderOnly}>
        <caption>Vrijednosti grafa: {title}</caption>
        <thead>
          <tr>
            <th scope="col">Vrijeme u Hrvatskoj</th>
            {visible.map((item) => (
              <th scope="col" key={item.id}>
                {item.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {tableTimes.map((timestamp) => (
            <tr key={timestamp}>
              <th scope="row">
                <time dateTime={new Date(timestamp).toISOString()}>
                  {TIME_FULL.format(timestamp)}
                </time>
              </th>
              {valueByTime.map((item, index) => {
                const value = item.get(timestamp)
                return (
                  <td key={visible[index]?.id ?? index}>
                    {value === null || value === undefined
                      ? 'Nema podatka'
                      : `${VALUE.format(value)} ${unit}`}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}
