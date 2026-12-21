package organization

import "time"

// Access combines action grants at the point of use. A workflow uses the local
// model only. A role that grants inference or export alone cannot read a file.
func (p *Policy) Access(q Request, now time.Time) Decision {
	first := p.Decide(q, now)
	if !first.Allowed || q.Action == Read || q.Action == Manage {
		return first
	}
	if q.Action == Workflow {
		local := q
		local.Action = Local
		local.Provider = "onsite"
		if d := p.Decide(local, now); !d.Allowed {
			return d
		}
	}
	read := q
	read.Action, read.Provider = Read, ""
	if d := p.Decide(read, now); !d.Allowed {
		return deny("This action also requires permission to read the content.")
	}
	return first
}
