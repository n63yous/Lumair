using Lumair.Shared;

namespace Lumair.Engine;

/// <summary>Recent activity / notification center (last 300 events, kept in memory).</summary>
internal sealed class Events
{
    readonly List<EventItem> _items = new();
    readonly object _gate = new();
    long _next = 1;
    public Action<EventItem>? Popup;

    public long LastId { get { lock (_gate) return _next - 1; } }
    public int Unread { get { lock (_gate) return _items.Count(e => !e.Read); } }

    public void Add(string category, string severity, string title, string message = "", bool popup = false)
    {
        EventItem e;
        lock (_gate)
        {
            e = new EventItem { Id = _next++, Time = DateTime.UtcNow, Category = category, Severity = severity, Title = title, Message = message };
            _items.Add(e);
            if (_items.Count > 300) _items.RemoveAt(0);
        }
        Log.Info($"[{category}] {title}{(message.Length > 0 ? ": " + message : "")}");
        if (popup) Popup?.Invoke(e);
    }

    public List<EventItem> Since(long id)
    {
        lock (_gate) return _items.Where(e => e.Id > id).Select(Clone).ToList();
    }

    static EventItem Clone(EventItem e) => new()
    {
        Id = e.Id, Time = e.Time, Category = e.Category, Severity = e.Severity, Title = e.Title, Message = e.Message, Read = e.Read,
    };

    public void MarkRead(string? arg)
    {
        lock (_gate)
            foreach (var e in _items)
                if (arg == "all" || e.Id.ToString() == arg) e.Read = true;
    }

    public void Dismiss(string? arg)
    {
        lock (_gate)
        {
            if (arg == "all") _items.Clear();
            else _items.RemoveAll(e => e.Id.ToString() == arg);
        }
    }
}
