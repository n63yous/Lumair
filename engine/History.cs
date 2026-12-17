using Lumair.Shared;

namespace Lumair.Engine;

/// <summary>
/// Sensor history in two fixed rings: recent samples (up to 3600) and 1-minute averages (24 h).
/// Floats, no per-sample allocations after start-up; well under 1 MB.
/// </summary>
internal sealed class History
{
    readonly string[] _ids;
    readonly int _n;
    readonly long[] _fineT; readonly float[] _fine; int _fineHead, _fineCount;
    readonly long[] _coarseT; readonly float[] _coarse; int _coarseHead, _coarseCount;
    const int FineCap = 3600, CoarseCap = 1440;
    readonly double[] _acc; readonly int[] _accN; long _accMinute = -1;
    readonly object _gate = new();

    public History(IEnumerable<string> metricIds)
    {
        _ids = metricIds.ToArray();
        _n = _ids.Length;
        _fineT = new long[FineCap]; _fine = new float[FineCap * _n];
        _coarseT = new long[CoarseCap]; _coarse = new float[CoarseCap * _n];
        _acc = new double[_n]; _accN = new int[_n];
    }

    public void Add(DateTime utc, Func<string, double?> value)
    {
        long ms = new DateTimeOffset(utc).ToUnixTimeMilliseconds();
        long minute = ms / 60000;
        lock (_gate)
        {
            if (_accMinute != -1 && minute != _accMinute) FlushMinute();
            _accMinute = minute;
            int row = _fineHead * _n;
            _fineT[_fineHead] = ms;
            for (int i = 0; i < _n; i++)
            {
                var v = value(_ids[i]);
                _fine[row + i] = v is double d ? (float)d : float.NaN;
                if (v is double dv) { _acc[i] += dv; _accN[i]++; }
            }
            _fineHead = (_fineHead + 1) % FineCap;
            if (_fineCount < FineCap) _fineCount++;
        }
    }

    void FlushMinute()
    {
        int row = _coarseHead * _n;
        _coarseT[_coarseHead] = _accMinute * 60000 + 30000;
        for (int i = 0; i < _n; i++)
        {
            _coarse[row + i] = _accN[i] > 0 ? (float)(_acc[i] / _accN[i]) : float.NaN;
            _acc[i] = 0; _accN[i] = 0;
        }
        _coarseHead = (_coarseHead + 1) % CoarseCap;
        if (_coarseCount < CoarseCap) _coarseCount++;
    }

    /// <summary>Samples from the last <paramref name="seconds"/>, at most <paramref name="maxPoints"/> per series.</summary>
    public HistoryData Query(int seconds, int maxPoints = 600)
    {
        lock (_gate)
        {
            long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            long from = now - seconds * 1000L;
            bool useFine = _fineCount > 0 && _fineT[(_fineHead - _fineCount + FineCap) % FineCap] <= from || seconds <= 3600;
            var (times, data, head, count, cap) = useFine ? (_fineT, _fine, _fineHead, _fineCount, FineCap) : (_coarseT, _coarse, _coarseHead, _coarseCount, CoarseCap);

            var rows = new List<int>();
            for (int k = 0; k < count; k++)
            {
                int idx = (head - count + k + cap) % cap;
                if (times[idx] >= from) rows.Add(idx);
            }
            int step = Math.Max(1, (int)Math.Ceiling(rows.Count / (double)maxPoints));
            var result = new HistoryData();
            var series = _ids.Select(id => new MetricSeries { Id = id }).ToArray();
            for (int r = 0; r < rows.Count; r += step)
            {
                int idx = rows[r];
                result.Times.Add(times[idx]);
                for (int i = 0; i < _n; i++)
                {
                    float v = data[idx * _n + i];
                    series[i].Values.Add(float.IsNaN(v) ? null : Math.Round(v, 1));
                }
            }
            result.Series = series.ToList();
            return result;
        }
    }
}
