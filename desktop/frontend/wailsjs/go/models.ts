export namespace main {
	
	export class DesktopStatus {
	    backend_url: string;
	    backend_ready: boolean;
	    managed_backend: boolean;
	    message: string;
	
	    static createFrom(source: any = {}) {
	        return new DesktopStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.backend_url = source["backend_url"];
	        this.backend_ready = source["backend_ready"];
	        this.managed_backend = source["managed_backend"];
	        this.message = source["message"];
	    }
	}

}

