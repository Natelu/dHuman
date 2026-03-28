#!/bin/bash

# dHuman CLI - 数字人自动播报系统启动工具
# 用法: ./dhuman.sh [start|stop|status|logs|help]

set -e

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# 配置
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
FRONTEND_PORT=${FRONTEND_PORT:-8889}
BACKEND_PORT=${BACKEND_PORT:-8080}
FRONTEND_PID_FILE="${SCRIPT_DIR}/.dhuman_frontend.pid"
BACKEND_PID_FILE="${SCRIPT_DIR}/.dhuman_backend.pid"
FRONTEND_LOG="${SCRIPT_DIR}/.dhuman_frontend.log"
BACKEND_LOG="${SCRIPT_DIR}/.dhuman_backend.log"

# 打印带颜色的消息
print_info() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

print_success() {
    echo -e "${GREEN}[OK]${NC} $1"
}

print_warn() {
    echo -e "${YELLOW}[WARN]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# 检查端口是否被占用
check_port() {
    local port=$1
    if lsof -Pi :$port -sTCP:LISTEN -t >/dev/null 2>&1; then
        return 0  # 端口被占用
    else
        return 1  # 端口空闲
    fi
}

# 获取进程 PID
get_pid() {
    local pid_file=$1
    if [ -f "$pid_file" ]; then
        cat "$pid_file"
    fi
}

# 检查进程是否运行
is_running() {
    local pid=$1
    if [ -z "$pid" ]; then
        return 1
    fi
    kill -0 "$pid" 2>/dev/null
}

# 启动前端服务
start_frontend() {
    if check_port $FRONTEND_PORT; then
        print_error "前端端口 $FRONTEND_PORT 已被占用"
        return 1
    fi

    print_info "启动前端服务在端口 $FRONTEND_PORT..."
    cd "$SCRIPT_DIR"
    nohup python3 -m http.server $FRONTEND_PORT > "$FRONTEND_LOG" 2>&1 &
    local pid=$!
    echo $pid > "$FRONTEND_PID_FILE"
    sleep 1
    
    if is_running $pid; then
        print_success "前端服务已启动 (PID: $pid)"
        echo "        访问地址: http://localhost:$FRONTEND_PORT"
    else
        print_error "前端服务启动失败"
        return 1
    fi
}

# 启动后端服务
start_backend() {
    if check_port $BACKEND_PORT; then
        print_error "后端端口 $BACKEND_PORT 已被占用"
        return 1
    fi

    # 检查 backend_proxy.py 或类似的后端文件
    if [ ! -f "$SCRIPT_DIR/backend_proxy.py" ]; then
        print_warn "后端代理文件不存在，跳过启动后端服务"
        return 0
    fi

    print_info "启动后端服务在端口 $BACKEND_PORT..."
    cd "$SCRIPT_DIR"
    nohup python3 backend_proxy.py > "$BACKEND_LOG" 2>&1 &
    local pid=$!
    echo $pid > "$BACKEND_PID_FILE"
    sleep 2

    if is_running $pid; then
        print_success "后端服务已启动 (PID: $pid)"
        echo "        API 地址: http://localhost:$BACKEND_PORT"
    else
        print_error "后端服务启动失败"
        cat "$BACKEND_LOG"
        return 1
    fi
}

# 停止前端服务
stop_frontend() {
    local pid=$(get_pid "$FRONTEND_PID_FILE")
    
    if [ -z "$pid" ]; then
        print_warn "前端服务未运行"
        return 0
    fi

    if is_running $pid; then
        print_info "停止前端服务 (PID: $pid)..."
        kill $pid
        sleep 1
        
        if is_running $pid; then
            kill -9 $pid
        fi
        rm -f "$FRONTEND_PID_FILE"
        print_success "前端服务已停止"
    else
        rm -f "$FRONTEND_PID_FILE"
        print_warn "前端服务未运行"
    fi
}

# 停止后端服务
stop_backend() {
    local pid=$(get_pid "$BACKEND_PID_FILE")
    
    if [ -z "$pid" ]; then
        print_warn "后端服务未运行"
        return 0
    fi

    if is_running $pid; then
        print_info "停止后端服务 (PID: $pid)..."
        kill $pid
        sleep 1
        
        if is_running $pid; then
            kill -9 $pid
        fi
        rm -f "$BACKEND_PID_FILE"
        print_success "后端服务已停止"
    else
        rm -f "$BACKEND_PID_FILE"
        print_warn "后端服务未运行"
    fi
}

# 查看服务状态
show_status() {
    echo ""
    echo "=== dHuman 服务状态 ==="
    echo ""
    
    # 前端服务状态
    local frontend_pid=$(get_pid "$FRONTEND_PID_FILE")
    echo -n "前端服务 (端口 $FRONTEND_PORT): "
    if [ -n "$frontend_pid" ] && is_running $frontend_pid; then
        print_success "运行中 (PID: $frontend_pid)"
        echo "  访问地址: ${BLUE}http://localhost:$FRONTEND_PORT${NC}"
    else
        print_error "未运行"
    fi
    echo ""
    
    # 后端服务状态
    local backend_pid=$(get_pid "$BACKEND_PID_FILE")
    echo -n "后端服务 (端口 $BACKEND_PORT): "
    if [ -n "$backend_pid" ] && is_running $backend_pid; then
        print_success "运行中 (PID: $backend_pid)"
        echo "  API 地址: ${BLUE}http://localhost:$BACKEND_PORT${NC}"
    else
        print_error "未运行"
    fi
    echo ""
}

# 查看日志
show_logs() {
    local service=$1
    
    if [ "$service" = "frontend" ] || [ "$service" = "all" ]; then
        echo "=== 前端日志 ==="
        if [ -f "$FRONTEND_LOG" ]; then
            tail -f "$FRONTEND_LOG"
        else
            print_warn "前端日志文件不存在"
        fi
    fi
    
    if [ "$service" = "backend" ] || [ "$service" = "all" ]; then
        echo "=== 后端日志 ==="
        if [ -f "$BACKEND_LOG" ]; then
            tail -f "$BACKEND_LOG"
        else
            print_warn "后端日志文件不存在"
        fi
    fi
}

# 显示帮助信息
show_help() {
    cat << EOF
${BLUE}dHuman CLI - 数字人自动播报系统${NC}

${YELLOW}用法:${NC}
  ./dhuman.sh [COMMAND] [OPTIONS]

${YELLOW}命令:${NC}
  start              启动所有服务 (前端 + 后端)
  start-frontend     仅启动前端服务
  start-backend      仅启动后端服务
  stop               停止所有服务
  stop-frontend      仅停止前端服务
  stop-backend       仅停止后端服务
  status             显示服务状态
  logs               显示所有日志 (实时)
  logs-frontend      显示前端日志 (实时)
  logs-backend       显示后端日志 (实时)
  restart            重启所有服务
  help               显示此帮助信息

${YELLOW}示例:${NC}
  # 启动所有服务
  ./dhuman.sh start

  # 查看状态
  ./dhuman.sh status

  # 查看实时日志
  ./dhuman.sh logs

  # 停止所有服务
  ./dhuman.sh stop

${YELLOW}配置:${NC}
  设置环境变量来改变端口:
    export FRONTEND_PORT=8889
    export BACKEND_PORT=8080

${YELLOW}访问应用:${NC}
  前端: http://localhost:${FRONTEND_PORT}
  后端: http://localhost:${BACKEND_PORT}

EOF
}

# 主程序
main() {
    local command=${1:-help}
    
    case "$command" in
        start)
            start_frontend
            start_backend
            echo ""
            print_success "所有服务已启动！"
            echo ""
            show_status
            ;;
        start-frontend)
            start_frontend
            ;;
        start-backend)
            start_backend
            ;;
        stop)
            stop_frontend
            stop_backend
            print_success "所有服务已停止！"
            ;;
        stop-frontend)
            stop_frontend
            ;;
        stop-backend)
            stop_backend
            ;;
        status)
            show_status
            ;;
        logs)
            show_logs "all"
            ;;
        logs-frontend)
            show_logs "frontend"
            ;;
        logs-backend)
            show_logs "backend"
            ;;
        restart)
            stop_frontend
            stop_backend
            sleep 1
            start_frontend
            start_backend
            echo ""
            print_success "所有服务已重启！"
            echo ""
            show_status
            ;;
        help|--help|-h)
            show_help
            ;;
        *)
            print_error "未知命令: $command"
            echo ""
            show_help
            exit 1
            ;;
    esac
}

main "$@"
