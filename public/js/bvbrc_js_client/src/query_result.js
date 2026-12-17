class QueryResult {
    constructor(items,meta={}){
        this.items=items
        this.start=meta.start||0
        // undefined when the server did not say (no Content-Range): unknown, which is not the size of this page, and a
        // real total of 0 is kept
        this.total_items = meta.total_items
    }
}

module.exports = QueryResult